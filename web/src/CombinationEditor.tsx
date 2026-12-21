import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Layers3, X } from 'lucide-react'
import { isComposable } from '../shared/materials.mjs'
import { sceneLabel, sceneKey } from '../shared/scenes.mjs'
import { api, kind, kinds, types, type Note } from './model'
import { Dialog } from './Reader'
import { NoteLabel } from './Relationships'
import { useScenes } from './Scenes'
import { useMaterialTask } from './useMaterialTask'
import {
  memberKey,
  reference,
  status,
  useTasks,
  type Member,
  type PersonalRef,
  type PluginRef,
  type Combination,
} from './TaskLibrary'

type Plugin = { id: string; name: string; version: string; source: string; path: string }
type Listing = { items: Plugin[]; errors: string[] }
export type Snapshot = Pick<Plugin, 'id'> & Partial<Plugin> & { error?: string }

export function snapshotError(entry: PluginRef, row: Snapshot) {
  if (row.error) return row.error
  if (row.id !== entry.plugin || row.name !== entry.name || row.version !== entry.version)
    return '插件引用与快照不符，请重新选择。'
}

export function useSnapshots(members: Member[]) {
  const { libraryId, notes } = useTasks()
  const ids = members.flatMap((x) => ('plugin' in x ? [x.plugin] : [])).join(',')
  const [rows, setRows] = useState<Snapshot[]>([])
  const [attempt, retry] = useState(0)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!ids) {
      setRows([])
      setError('')
      return
    }
    const request = new AbortController()
    setError('')
    api<Snapshot[]>('combinations/resolve', { libraryId, ids: ids.split(',') }, request.signal)
      .then((value) => {
        if (!request.signal.aborted) setRows(value)
      })
      .catch(() => {
        if (!request.signal.aborted) {
          setRows([])
          setError('无法核对插件快照。')
        }
      })
    return () => request.abort()
  }, [ids, libraryId, notes, attempt])
  const byId = new Map(rows.map((row) => [row.id, row]))
  const resolve = (entry: PluginRef) => {
    const row = byId.get(entry.plugin)
    if (row) return { ...row, error: snapshotError(entry, row) }
  }
  return { rows, resolve, error, retry: () => retry((n) => n + 1) }
}
type Snapshots = ReturnType<typeof useSnapshots>
export function MemberLabel({ entry, snapshots }: { entry: Member; snapshots?: Snapshots }) {
  const { byPath } = useTasks()
  if ('path' in entry) {
    const n = byPath.get(entry.path)
    return n ? (
      <NoteLabel note={n} />
    ) : (
      <span className="task-label">
        <strong>已移走或不可用</strong>
        <small>{entry.path}</small>
      </span>
    )
  }
  const found = snapshots?.resolve(entry)
  return (
    <span className="task-label">
      <strong>
        {entry.name} · {entry.version || '版本未标注'}
      </strong>
      <small>
        插件 · {found?.source ? found.source + ' / ' + found.path : entry.plugin.slice(0, 10)}
      </small>
      {found?.error ? (
        <span className="task-warning">{found.error}</span>
      ) : (
        !found && !snapshots?.error && <small>核对中…</small>
      )}
    </span>
  )
}

export function move<T>(items: T[], index: number, delta: number) {
  const next = items.slice()
  next.splice(index + delta, 0, ...next.splice(index, 1))
  return next
}

export function Order({
  index,
  total,
  reorder,
  remove,
}: {
  index: number
  total: number
  reorder: (delta: number) => void
  remove?: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  return (
    <div className="task-order" ref={ref}>
      {[-1, 1].map((delta) => {
        const Icon = delta < 0 ? ArrowUp : ArrowDown
        const label = delta < 0 ? '上移' : '下移'
        return (
          <button
            key={delta}
            className="icon"
            title={label}
            aria-label={label}
            disabled={index + delta < 0 || index + delta >= total}
            onClick={() => {
              reorder(delta)
              requestAnimationFrame(() => {
                const buttons = ref.current?.querySelectorAll('button')
                const current = buttons?.[delta < 0 ? 0 : 1]
                const next = current?.disabled ? buttons?.[delta < 0 ? 1 : 0] : current
                next?.focus()
                next?.scrollIntoView({ block: 'nearest' })
              })
            }}
          >
            <Icon />
          </button>
        )
      })}
      {remove && (
        <button className="icon" title="移除" aria-label="移除" onClick={remove}>
          <X />
        </button>
      )}
    </div>
  )
}

function Candidates({
  selected,
  toggle,
}: {
  selected: Set<string>
  toggle: (entry: Member) => void
}) {
  const { notes } = useTasks()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('')
  const [plugins, setPlugins] = useState<Listing>()
  const [error, setError] = useState('')
  const [attempt, retry] = useState(0)
  const showPlugins = filter === 'plugins'
  useEffect(() => {
    if (!showPlugins) return
    const request = new AbortController()
    setError('')
    setPlugins(undefined)
    api<Listing>('plugins/list', {}, request.signal)
      .then((list) => {
        if (!request.signal.aborted) setPlugins(list)
      })
      .catch((e) => {
        if (!request.signal.aborted) setError(e.message)
      })
    return () => request.abort()
  }, [showPlugins, attempt])
  const words = query.toLowerCase().trim().split(/\s+/)
  const matches = (...fields: string[]) =>
    words.every((w) => fields.join(' ').toLowerCase().includes(w))
  const personal = notes.filter(
    (n) =>
      kind(n) !== 'inbox' &&
      (!filter || kind(n) === filter) &&
      matches(n.info.title, n.path, ...n.info.tags, ...n.info.scenes),
  )
  const available = plugins?.items.filter((x) => matches(x.name, x.version, x.source, x.path))
  return (
    <section className="task-candidates">
      <h3>添加成员</h3>
      <div className="task-filter">
        <input
          className="task-input"
          type="search"
          placeholder="搜索标题或路径"
          aria-label="搜索组合成员"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select
          className="task-input"
          aria-label="成员类型"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value)
            setQuery('')
          }}
        >
          <option value="">全部个人资产</option>
          {kinds.map((k) => (
            <option value={k} key={k}>
              {types[k].name}
            </option>
          ))}
          <option value="plugins">插件</option>
        </select>
      </div>
      <div className="task-options">
        {showPlugins ? (
          <>
            {error && (
              <p role="alert">
                {error}{' '}
                <button className="link" onClick={() => retry((x) => x + 1)}>
                  重试
                </button>
              </p>
            )}
            {!plugins && !error && <p role="status">正在读取插件…</p>}
            {plugins?.errors.map((s, i) => (
              <p role="alert" key={i}>
                {s}
              </p>
            ))}
            {available?.map((x) => (
              <label key={x.id}>
                <input
                  type="checkbox"
                  checked={selected.has(x.id)}
                  onChange={() => toggle({ plugin: x.id, name: x.name, version: x.version })}
                />
                <span className="task-label">
                  <strong>
                    {x.name} · {x.version || '版本未标注'}
                  </strong>
                  <small>
                    {x.source} / {x.path} · {x.id.slice(0, 10)}
                  </small>
                </span>
              </label>
            ))}
            {available?.length === 0 && <p className="help">没有匹配的已收录插件</p>}
          </>
        ) : (
          <>
            {personal.map((n) => (
              <label key={n.path}>
                <input
                  type="checkbox"
                  checked={selected.has(n.path)}
                  onChange={() => toggle(reference(n))}
                />
                <NoteLabel note={n} />
              </label>
            ))}
            {!personal.length && <p className="help">没有匹配的个人资产</p>}
          </>
        )}
      </div>
    </section>
  )
}

export function CombinationEditor({
  scene,
  original,
  seed,
  close,
  done,
}: {
  scene?: string
  original?: Combination
  seed?: Note[]
  close: () => void
  done: (name: string) => void
}) {
  const { combos, byPath, refresh, scene: activeScene } = useTasks()
  const { names } = useScenes()
  const [revision, setRevision] = useState(combos.list!.revision)
  const [name, setName] = useState(original?.name || '')
  const [group, setGroup] = useState(scene || activeScene || '')
  const [materials, setMaterials] = useState<PersonalRef[]>(
    original?.materials || seed?.map(reference) || [],
  )
  const [companions, setCompanions] = useState<Member[]>(original?.companions || [])
  const snapshots = useSnapshots(companions)
  const { run, busy, error, setError } = useMaterialTask('editor')
  const selected = new Set([...materials, ...companions].map(memberKey))
  const exists = combos.items.some(
    (c) =>
      c.id !== original?.id &&
      sceneKey(c.scene) === sceneKey(group) &&
      sceneKey(c.name) === sceneKey(name),
  )
  const scenes = names.slice()
  if (group && !names.includes(group)) scenes.unshift(group)
  const title = original ? '编辑组合' : seed ? '保存为组合' : '新建组合'
  function toggle(entry: Member) {
    const add = !selected.has(memberKey(entry))
    if ('path' in entry && isComposable(entry.path.split('/')[0]))
      setMaterials(add ? [...materials, entry] : materials.filter((x) => x.path !== entry.path))
    else
      setCompanions(
        add ? [...companions, entry] : companions.filter((x) => memberKey(x) !== memberKey(entry)),
      )
    setError('')
  }
  function list<T extends Member>(entries: T[], set: (items: T[]) => void) {
    return (
      <ol className="task-members">
        {entries.map((entry, i) => {
          const current = 'path' in entry ? byPath.get(entry.path) : undefined
          const changed = current && 'path' in entry && status(entry, current)
          return (
            <li key={memberKey(entry)}>
              <div className="task-row">
                <MemberLabel entry={entry} snapshots={snapshots} />
                <Order
                  index={i}
                  total={entries.length}
                  reorder={(d) => set(move(entries, i, d))}
                  remove={() => toggle(entry)}
                />
              </div>
              {changed && (
                <details>
                  <summary>版本已变化 · 核对新版本</summary>
                  <pre className="material-text">{current.content}</pre>
                  <button
                    className="secondary"
                    onClick={() =>
                      set(entries.map((x) => (x === entry ? (reference(current) as T) : x)))
                    }
                  >
                    更新引用
                  </button>
                </details>
              )}
            </li>
          )
        })}
      </ol>
    )
  }
  async function save() {
    const item = { id: original?.id, scene: group.trim(), name: name.trim(), materials, companions }
    await combos.write('save', revision, { item })
    done(item.name)
  }
  async function reload() {
    const [next, current] = await Promise.all([combos.read(), refresh()])
    if (!next || !current) throw Error('无法读取最新记录，请重试。')
    const latest = next.items.find((c) => c.id === original?.id)
    if (original) {
      if (!latest) throw Error('组合已被删除，请关闭后重新选择。')
      setName(latest.name)
      setMaterials(latest.materials)
      setCompanions(latest.companions)
      setGroup(latest.scene)
    }
    setRevision(next.revision)
  }
  return (
    <Dialog wide busy={busy} close={close}>
      <div className="manage-panel task-panel">
        <div className="manage-header">
          <span className="manage-icon">
            <Layers3 />
          </span>
          <div>
            <h2 tabIndex={-1} data-first>
              {title}
            </h2>
            <p>仅在本机保存引用和顺序，不保存正文。</p>
          </div>
        </div>
        <div className="manage-body">
          <fieldset className="material-fields" disabled={busy}>
            <div className="task-form">
              <label>
                场景
                <select
                  aria-label="组合场景"
                  className="task-input"
                  value={group}
                  disabled={!!scene}
                  onChange={(e) => setGroup(e.target.value)}
                >
                  <option value="">选择场景</option>
                  {scenes.map((s) => (
                    <option value={s} key={s}>
                      {sceneLabel(s)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                组合名称
                <input
                  aria-label="组合名称"
                  className="task-input"
                  placeholder="例如，制作前预算"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
            </div>
            {exists && <p role="alert">该场景已有同名组合，请更换名称。</p>}
            <div className="task-columns">
              <Candidates selected={selected} toggle={toggle} />
              <section className="task-chosen">
                <h3>
                  可复制的内容 <small>{materials.length}</small>
                </h3>
                {list(materials, setMaterials)}
                {!materials.length && <p>可选规则、上下文、提示词</p>}
                <h3>
                  配套能力与参考 <small>{companions.length}</small>
                </h3>
                {list(companions, setCompanions)}
                {!companions.length && <p>可选个人 Skill、插件等，仅供查看</p>}
                {snapshots.error && (
                  <p role="alert">
                    {snapshots.error}
                    <button className="link" onClick={snapshots.retry}>
                      重试
                    </button>
                  </p>
                )}
              </section>
            </div>
          </fieldset>
        </div>
        {error && (
          <div className="file-warning" role="alert">
            {error}
            <button className="link" disabled={busy} onClick={() => run(reload)}>
              重新读取{original ? '并放弃本次编辑' : ''}
            </button>
          </div>
        )}
        <div className="manage-footer">
          <small>已选 {selected.size} 项</small>
          <button className="secondary" disabled={busy} onClick={close}>
            取消
          </button>
          <button
            className="primary"
            onClick={() => run(save)}
            disabled={busy || !name.trim() || !group || !selected.size || exists}
          >
            {original ? '保存修改' : '保存组合'}
          </button>
        </div>
      </div>
    </Dialog>
  )
}
