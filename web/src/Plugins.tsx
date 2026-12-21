import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { PluginPlace } from './Navigation'
import {
  ArrowLeft,
  ChevronRight,
  Puzzle,
  ScanLine,
  Download,
  FileCode2,
  PackageOpen,
  Search,
} from 'lucide-react'
import { api } from './model'
import { SnapshotFile } from './SnapshotFile'
import { groupSnapshots, type SnapshotHit } from '../shared/snapshot-results.mjs'
import {
  SnapshotRows,
  SnapshotStatus,
  useSnapshotSearch,
  type SnapshotTarget,
  type Reading,
} from './SnapshotSearch'
import { Highlight, terms } from './Lookup'
import { Dialog } from './Reader'
import {
  Files,
  Results,
  Warning,
  bytes,
  usePlan,
  type Manifest,
  type FileEntry,
  type PanelProps,
} from './FileReview'
import { SkillReview, type Skill } from './SkillDiff'
import './plugins.css'

type Member = { name: string; root: string; path: string; description?: string; error?: string }
type Plugin = {
  id: string
  name: string
  version: string
  source: string
  path: string
  commit: string
  digest: string
  description: string
  capabilities: string[]
  formats: string[]
  skills: Member[]
  size: number
  count: number
}
type Saved = Plugin & {
  key: string
  category: string
  tags: string[]
  note: string
  revision: string
  saved: string
}
type Review = Plugin &
  Manifest & {
    prior?: string
    existing: boolean
    target: string
    diff: { action: string; path: string }[]
  }
type Scan = { ticket: string; items: Plugin[]; errors: string[] }
type Listing = { items: Saved[]; errors: string[] }
type Source = { file: FileEntry; entries: FileEntry[]; text: string | null }
export type PluginReading = Source & { item: Saved }
type InstallTarget = {
  id: string
  name: string
  commands: string[]
  status: 'install' | 'verify' | 'manual' | 'blocked'
  detail: string
  market: string
}
const names = { codex: 'Codex', claude: 'Claude Code', cursor: 'Cursor' }
const label = (id: string) => names[id as keyof typeof names] || id
const origin = (p: Plugin) => label(p.source) + ' · ' + p.path + (p.commit ? ' @ ' + p.commit : '')
const title = (p: Plugin) => p.name + ' · ' + (p.version || '未声明版本')
const request = <T,>(action: string, data: unknown) => api<T>('plugins/' + action, data)
const nothing = async () => {}
const includes = (q: string, values: string[]) =>
  values.join(' ').toLowerCase().includes(q.trim().toLowerCase())
const matches = (q: string, p: Plugin, extra: string[] = []) =>
  includes(q, [
    p.name,
    p.version,
    p.description,
    origin(p),
    ...p.skills.map((s) => s.name),
    ...p.capabilities,
    ...extra,
  ])
const toggle = (list: string[], id: string) =>
  list.includes(id) ? list.filter((x) => x !== id) : [...list, id]
function Frame({
  name,
  hint,
  close,
  busy,
  error,
  footer,
  children,
}: {
  name: string
  hint: string
  close: () => void
  busy: boolean
  error?: string
  footer?: ReactNode
  children: ReactNode
}) {
  return (
    <Dialog wide busy={busy} close={close}>
      <div className="manage-panel collection plugins">
        <header className="manage-header">
          <div className="manage-icon">
            <Puzzle />
          </div>
          <div>
            <h2 data-first tabIndex={-1}>
              {name}
            </h2>
            <p>{hint}</p>
          </div>
        </header>
        <div className="manage-body" aria-busy={busy}>
          {error && <Warning>{error}</Warning>}
          {busy && (
            <p role="status" className="scan-loading">
              正在处理，请稍候…
            </p>
          )}
          {children}
        </div>
        {footer && <footer className="manage-footer">{footer}</footer>}
      </div>
    </Dialog>
  )
}
function Back({ go, busy, children }: { go: () => void; busy: boolean; children: ReactNode }) {
  return (
    <button className="link" disabled={busy} onClick={go}>
      <ArrowLeft />
      {children}
    </button>
  )
}
function SelectTools({
  value,
  set,
  busy,
}: {
  value: string[]
  set: (ids: string[]) => void
  busy: boolean
}) {
  return (
    <div className="plugin-tools">
      {Object.entries(names).map(([id, n]) => (
        <label key={id}>
          <input
            type="checkbox"
            checked={value.includes(id)}
            disabled={busy}
            onChange={() => set(toggle(value, id))}
          />
          {n}
        </label>
      ))}
    </div>
  )
}
function Summary({ item }: { item: Plugin }) {
  return (
    <span className="plugin-summary">
      <strong>{title(item)}</strong>
      <small>{origin(item)}</small>
      {item.description && <span className="plugin-desc">{item.description}</span>}
      <span className="collection-tags">
        <span>{item.skills.filter((s) => !s.error).length} 个 Skill</span>
        {item.capabilities.map((k) => (
          <span key={k}>{k}</span>
        ))}
        <small>
          {item.count} 个文件 · {bytes(item.size)}
        </small>
      </span>
    </span>
  )
}
function Selection({
  ids,
  set,
  visible,
  busy,
}: {
  ids: string[]
  set: (ids: string[]) => void
  visible: string[]
  busy: boolean
}) {
  const all = !!visible.length && visible.every((id) => ids.includes(id))
  return (
    <div className="plugin-select">
      <button
        className="link"
        disabled={busy || !visible.length}
        onClick={() =>
          set(all ? ids.filter((id) => !visible.includes(id)) : [...new Set([...ids, ...visible])])
        }
      >
        {all ? '取消全选' : '全选当前结果'}
      </button>
      <span>已选 {ids.length} 项</span>
      {!!ids.length && (
        <button className="link" disabled={busy} onClick={() => set([])}>
          清空选择
        </button>
      )}
    </div>
  )
}

export function ScanPlugins({
  done,
  close,
  refresh = nothing,
}: {
  done: () => void
  close: () => void
  refresh?: PanelProps['refresh']
}) {
  const [tools, setTools] = useState<string[]>(['codex'])
  const [custom, setCustom] = useState(''),
    [url, setURL] = useState('')
  const [data, setData] = useState<Scan>(),
    [query, setQuery] = useState('')
  const [ids, setIds] = useState<string[]>([])
  const { run, busy, error, reset, plan, commit, preview, results } = usePlan<Review>(
    'plugins',
    refresh,
  )
  const ticket = useRef('')
  const active = useRef(true)
  function release() {
    if (ticket.current) void request('release', { ticket: ticket.current }).catch(() => {})
    ticket.current = ''
  }
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
      release()
    }
  }, [])
  const clear = () => {
    release()
    reset()
    setData(undefined)
    setIds([])
    setQuery('')
  }
  const rows = data?.items.filter((p) => matches(query, p)) ?? []
  const review = (ids: string[]) => preview({ ticket: data?.ticket, ids })
  const actions: Record<string, string> = {
    add: '新增',
    change: '修改',
    mode: '权限变化',
    remove: '移除',
  }
  return (
    <Frame
      name={results ? '收录结果' : plan ? '核对插件' : '扫描插件'}
      hint="仅在确认后保存完整快照。收录不会安装插件或执行脚本。"
      close={close}
      busy={busy}
      error={error}
      footer={
        results ? (
          <button className="primary" disabled={busy} onClick={done}>
            返回插件库
          </button>
        ) : plan ? (
          <>
            <Back busy={busy} go={reset}>
              返回选择
            </Back>
            <button className="primary" disabled={busy} onClick={commit}>
              确认收录
            </button>
          </>
        ) : (
          <>
            <Back busy={busy} go={done}>
              返回插件库
            </Back>
            <button className="primary" disabled={busy || !ids.length} onClick={() => review(ids)}>
              核对所选（{ids.length}）
            </button>
          </>
        )
      }
    >
      {results ? (
        <Results items={results} busy={busy} retry={review} />
      ) : plan ? (
        <>
          <Warning>
            快照保存在本机
            .playbook/plugins/。请核对隐藏文件、脚本、敏感配置及许可。新版会单独保存。
          </Warning>
          {plan.items.map((p) => (
            <article key={p.id} className="collection-item">
              <Summary item={p} />
              <p>{p.target}</p>
              {p.existing ? (
                <strong>已收录，将跳过</strong>
              ) : p.prior !== undefined ? (
                <details open>
                  <summary>
                    与上一份快照 {p.prior} 比较 · {p.diff.length} 项变化
                  </summary>
                  {p.diff.map((x) => (
                    <p key={x.path}>
                      {actions[x.action]} · {x.path}
                    </p>
                  ))}
                </details>
              ) : (
                <p>新增快照</p>
              )}
              <Files data={p} />
            </article>
          ))}
        </>
      ) : (
        <>
          <div className="plugin-inputs">
            <SelectTools
              busy={busy}
              value={tools}
              set={(t) => {
                clear()
                setTools(t)
              }}
            />
            <label>
              自定义目录
              <input
                disabled={busy}
                value={custom}
                onChange={(e) => {
                  clear()
                  setCustom(e.target.value)
                }}
                placeholder="主目录下的专用目录，如 ~/my-plugins"
              />
            </label>
            <label>
              GitHub 链接
              <input
                disabled={busy}
                value={url}
                onChange={(e) => {
                  clear()
                  setURL(e.target.value)
                }}
                placeholder="公开仓库或插件目录的 HTTPS 链接"
              />
            </label>
            <p className="manage-sub">
              只扫描所选位置。填写 GitHub 链接会匿名浅克隆对应版本到临时目录。
            </p>
            <button
              className="secondary"
              disabled={busy || !(tools.length || custom.trim() || url.trim())}
              onClick={() => {
                clear()
                void run(async () => {
                  const scan = await request<Scan>('scan', {
                    tools,
                    custom: custom.trim(),
                    url: url.trim(),
                  })
                  ticket.current = scan.ticket
                  // A browser Back can unmount the panel before the server returns its ticket.
                  if (!active.current) return release()
                  setData(scan)
                })
              }}
            >
              <ScanLine />
              开始扫描
            </button>
          </div>
          {data && (
            <>
              {!!data.errors.length && (
                <Warning>
                  {data.errors.map((x, i) => (
                    <div key={i}>{x}</div>
                  ))}
                </Warning>
              )}
              <div className="collection-bar">
                <strong>{data.items.length} 个候选</strong>
                <input
                  aria-label="筛选插件"
                  placeholder="筛选名称、来源或能力"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
              <Selection ids={ids} set={setIds} visible={rows.map((p) => p.id)} busy={busy} />
              {!rows.length && <p className="collection-empty">未找到插件，请调整来源或筛选。</p>}
              {rows.map((p) => (
                <label key={p.id} className="collection-item selectable">
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={ids.includes(p.id)}
                    onChange={() => setIds(toggle(ids, p.id))}
                  />
                  <Summary item={p} />
                </label>
              ))}
            </>
          )}
        </>
      )}
    </Frame>
  )
}

function Install({ item, back }: { item: Saved; back: () => void }) {
  const [targets, setTargets] = useState<string[]>([])
  const { plan, results, busy, error, preview, commit, reset } = usePlan<InstallTarget>(
    'plugins/install',
    nothing,
  )
  const status = { install: '将安装', verify: '仅核对', manual: '待手动安装', blocked: '不可安装' }
  return (
    <Frame
      name="安装与同步"
      hint={title(item) + ' · 安装整个插件包，包括其中的全部能力。'}
      busy={busy}
      error={error}
      close={back}
      footer={
        <>
          <Back go={plan && !results ? reset : back} busy={busy}>
            {plan && !results ? '返回选择' : '返回详情'}
          </Back>
          {!results &&
            (plan ? (
              <button
                className="primary"
                disabled={busy || plan.items.every((i) => ['manual', 'blocked'].includes(i.status))}
                onClick={commit}
              >
                确认安装与同步
              </button>
            ) : (
              <button
                className="primary"
                disabled={busy || !targets.length}
                onClick={() => preview({ id: item.id, targets })}
              >
                预览安装
              </button>
            ))}
        </>
      }
    >
      <Summary item={item} />
      {results ? (
        <Results
          items={results}
          busy={busy}
          retry={(ids) => preview({ id: item.id, targets: ids })}
        />
      ) : (
        <>
          <Warning>
            请先核对源码和来源。安装会登记本地市场并修改工具配置，工具可能运行 Hooks 和 MCP
            服务。请保留快照目录，另行确认加载及授权。
          </Warning>
          {plan ? (
            plan.items.map((t) => (
              <article className="collection-item" key={t.id}>
                <strong>
                  {t.name} · {status[t.status]}
                </strong>
                <p>{t.detail}</p>
                {t.commands.map((cmd, i) => (
                  <code className="plugin-command" key={i}>
                    {cmd}
                  </code>
                ))}
              </article>
            ))
          ) : (
            <>
              <h3>选择目标工具</h3>
              <SelectTools value={targets} set={setTargets} busy={busy} />
            </>
          )}
        </>
      )}
    </Frame>
  )
}

function Extract({
  item,
  back,
  refresh,
}: {
  item: Saved
  back: () => void
  refresh: PanelProps['refresh']
}) {
  const [selected, setSelected] = useState<string[]>([]),
    [query, setQuery] = useState('')
  const { plan, results, busy, error, preview, commit, reset } = usePlan<Skill>(
    'plugins/extract',
    refresh,
  )
  const visible = item.skills.filter((s) => includes(query, [s.name, s.description || '', s.path]))
  function review(names: string[], overrides: string[] = []) {
    return preview({
      origin: { id: item.id, version: item.digest },
      direction: 'import',
      items: names.map((name) => ({
        name,
        root: 'collection',
        overwrite: overrides.includes(name),
      })),
    })
  }
  return (
    <Frame
      name="提取 Skill"
      hint={title(item) + ' · 只复制所选目录，依赖插件的能力可能需要额外配置。'}
      busy={busy}
      error={error}
      close={back}
      footer={
        <>
          <Back go={plan && !results ? reset : back} busy={busy}>
            {plan && !results ? '返回选择' : '返回详情'}
          </Back>
          {!results &&
            (plan ? (
              <button className="primary" disabled={busy} onClick={commit}>
                确认提取
              </button>
            ) : (
              <button
                className="primary"
                disabled={busy || !selected.length}
                onClick={() => review(selected)}
              >
                预览提取（{selected.length}）
              </button>
            ))}
        </>
      }
    >
      {results ? (
        <Results
          items={results}
          busy={busy}
          retry={(ids) => review(ids.map((id) => id.slice('collection/'.length)))}
        />
      ) : plan ? (
        <>
          <Warning>个人库文件可随 Git 分享。请先检查内容及许可，覆盖前备份目标独有文件。</Warning>
          {plan.items.map((row) => {
            const member = item.skills.find((s) => s.name === row.name)!
            return (
              <SkillReview
                key={row.id}
                row={row}
                busy={busy}
                token={plan.token}
                channel="plugins/extract"
                sources={{
                  collection: {
                    label: item.name,
                    path: item.name + '/' + (member.root ? member.root + '/' : ''),
                  },
                  library: { label: '个人库', path: 'skills/' },
                }}
                update={(yes) =>
                  review(
                    plan.items.map((x) => x.name),
                    plan.items
                      .filter((x) => (x.id === row.id ? yes : x.overwrite))
                      .map((x) => x.name),
                  )
                }
              />
            )
          })}
        </>
      ) : (
        <>
          <div className="collection-bar">
            <input
              aria-label="筛选 Skill"
              placeholder="筛选 Skill 名称或用途"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <Selection
            ids={selected}
            set={setSelected}
            busy={busy}
            visible={visible.filter((s) => !s.error).map((s) => s.name)}
          />
          {visible.map((s) => (
            <label key={s.path} className="collection-item selectable">
              <input
                type="checkbox"
                checked={selected.includes(s.name)}
                disabled={busy || !!s.error}
                onChange={() => setSelected(toggle(selected, s.name))}
              />
              <span>
                <strong>{s.name}</strong>
                <small>{s.path}</small>
                <small>{s.error || s.description}</small>
              </span>
            </label>
          ))}
          {!visible.length && <p>没有匹配的 Skill。</p>}
        </>
      )}
    </Frame>
  )
}

type PageProps = {
  fromTask?: boolean
  place: PluginPlace
  update: (place: PluginPlace) => void
  open: (target: SnapshotTarget, data: Reading) => void
  initial?: PluginReading
  back: () => void
  refresh: PanelProps['refresh']
  sidebar: ReactNode
  revision: number
}

function Detail({
  fromTask,
  item,
  initial,
  back,
  refresh,
  place,
  update,
  sidebar,
}: Omit<PageProps, 'open' | 'revision'> & { item: Saved }) {
  const [mode, setMode] = useState<'install' | 'extract'>()
  const [category, setCategory] = useState(item.category),
    [tags, setTags] = useState(item.tags.join('，')),
    [note, setNote] = useState(item.note)
  const [revision, setRevision] = useState(item.revision),
    [saved, setSaved] = useState(false)
  const [source, setSource] = useState<Source | undefined>(initial)
  const [loading, setLoading] = useState(!initial)
  const [failure, setFailure] = useState('')
  const [attempt, retry] = useState(0)
  const { run, error, busy: saving } = usePlan<Review>('plugins', nothing)
  const raw = !!place.raw
  const setRaw = (raw: boolean) => update({ ...place, raw, fileTop: undefined })
  const read = (path?: string) => {
    if (path === place.file && !failure) return
    setLoading(true)
    setFailure('')
    update({
      ...place,
      file: path,
      raw: false,
      top: undefined,
      fileTop: 0,
      position: undefined,
      stamp: path === place.file ? place.stamp : undefined,
    })
    if (path === place.file) retry((n) => n + 1)
  }
  const file = !loading && !failure ? source : undefined
  const busy = saving || loading
  useEffect(() => {
    if (initial) return
    const controller = new AbortController()
    api<Source>(
      'plugins/read',
      { id: item.id, path: place.file, stamp: place.stamp },
      controller.signal,
    )
      .then((next) => {
        if (!controller.signal.aborted) setSource(next)
      })
      .catch((e) => {
        if (!controller.signal.aborted) setFailure(e.message)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [item.id, place.file, attempt])

  useLayoutEffect(() => {
    if (!file) return
    const viewer = document.querySelector('.plugin-page .source-text > [tabindex]')
    if (viewer) viewer.scrollTop = place.fileTop ?? 0
    if (place.top !== undefined) window.scrollTo(0, place.top)
  }, [file])
  return (
    <>
      <div className="catalog-heading">
        <div className="flex">
          {sidebar}
          <Back go={back} busy={saving}>
            {fromTask ? '返回任务清单' : place.fromSearch ? '返回搜索结果' : '返回插件库'}
          </Back>
        </div>
        <div className="flex plugin-actions">
          <button
            className="secondary"
            disabled={!file || busy || !item.skills.some((s) => !s.error)}
            onClick={() => setMode('extract')}
          >
            <PackageOpen />
            提取 Skill
          </button>
          <button className="primary" disabled={!file || busy} onClick={() => setMode('install')}>
            <Download />
            安装与同步
          </button>
        </div>
      </div>
      <h1 tabIndex={-1}>{title(item)}</h1>
      <p className="collection-info">{origin(item)}</p>
      <p>{item.description}</p>
      {error && <Warning>{error}</Warning>}
      {busy && <p role="status">{saving ? '正在保存…' : '正在读取插件…'}</p>}
      {failure && (
        <Warning>
          文件不可用 · {failure}
          <button className="link" onClick={() => read(place.file)}>
            重试
          </button>
          {place.file && (
            <button className="link" onClick={() => read()}>
              打开入口文件
            </button>
          )}
        </Warning>
      )}
      <p className="collection-info">
        收录于 {new Date(item.saved).toLocaleString()} · {item.count} 个文件 · {bytes(item.size)} ·
        快照 {item.digest.slice(0, 12)}
      </p>
      <div className="collection-tags">
        {[...item.formats.map(label), ...item.capabilities].map((x) => (
          <span key={x}>{x}</span>
        ))}
      </div>
      <details
        className="collection-notes"
        open={['分类', '标签', '备注'].includes(place.field || '')}
        onChange={() => setSaved(false)}
      >
        <summary>分类与备注{saved ? ' · 已保存' : ''}</summary>
        <label>
          分类
          <input
            disabled={busy}
            maxLength={48}
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          />
        </label>
        <label>
          标签
          <input
            disabled={busy}
            placeholder="用逗号分隔"
            value={tags}
            onChange={(e) => setTags(e.target.value)}
          />
        </label>
        <label>
          个人备注
          <textarea
            disabled={busy}
            rows={3}
            maxLength={8000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        <button
          className="secondary"
          disabled={busy}
          onClick={() =>
            run(async () => {
              const next = await request<{ revision: string }>('notes', {
                id: item.id,
                revision,
                category: category.trim(),
                tags: [
                  ...new Set(
                    tags
                      .split(/[,，]/)
                      .map((s) => s.trim())
                      .filter(Boolean),
                  ),
                ],
                note,
              })
              setRevision(next.revision)
              if (place.stamp) update({ ...place, stamp: undefined })
              setSaved(true)
            })
          }
        >
          保存备注
        </button>
      </details>
      {!!item.skills.length && (
        <details className="plugin-members">
          <summary>包含的 Skill（{item.skills.length}）</summary>
          <div className="collection-tags">
            {item.skills.map((s) => (
              <button
                disabled={busy || !!s.error || s.path === file?.file.path}
                key={s.path}
                onClick={() => read(s.path)}
              >
                {s.name}
                {s.error && ' · ' + s.error}
              </button>
            ))}
          </div>
        </details>
      )}
      {source && (
        <div className="source-grid">
          <div className="source-list">
            <strong>文件目录</strong>
            {source.entries
              .filter((e) => e.type === 'file')
              .map((e) => (
                <button
                  key={e.path}
                  aria-pressed={file?.file.path === e.path}
                  disabled={saving}
                  onClick={() => {
                    if (file?.file.path !== e.path) read(e.path)
                  }}
                >
                  <FileCode2 />
                  {e.path}
                  {e.exec ? ' · 可执行' : ''}
                </button>
              ))}
          </div>
          {file && (
            <SnapshotFile
              key={file.file.path}
              file={file.file}
              text={file.text}
              raw={raw}
              setRaw={setRaw}
              position={place.position}
              resume={place.fileTop !== undefined}
            />
          )}
        </div>
      )}
      {mode === 'extract' && (
        <Extract item={item} refresh={refresh} back={() => setMode(undefined)} />
      )}
      {mode === 'install' && <Install item={item} back={() => setMode(undefined)} />}
    </>
  )
}

function browseRows(rows: Saved[], bySkill: boolean) {
  return rows.flatMap((row): SnapshotHit[] => {
    const hit = { ...row, title: row.name, entry: '', tier: 0, score: 0, evidence: [] }
    if (!bySkill) return [hit]
    return row.skills
      .filter((s) => !s.error)
      .map((s) => ({
        ...hit,
        entry: s.path,
        title: s.name,
        description: s.description || '',
      }))
  })
}

function PluginList({
  data,
  place,
  update,
  open,
  sidebar,
  reload,
  revision,
}: Pick<PageProps, 'place' | 'update' | 'open' | 'sidebar' | 'revision'> & {
  data: Listing
  reload: () => void
}) {
  const [scanning, setScanning] = useState(false)
  const { query, category, selected, view = 'plugins', unfolded = [] } = place
  const bySkill = view === 'skills'
  const [composing, setComposing] = useState<string>()
  const categories = new Set(data.items.map((x) => x.category).filter(Boolean))
  if (category) categories.add(category)
  const [beforeScan, setBeforeScan] = useState<Set<string>>()
  const state = useSnapshotSearch({
    library: place.library,
    source: 'plugins',
    query,
    category,
    visible: true,
    revision,
    unfold: unfolded,
    visit: open,
    toggle: (key) => update({ ...place, unfolded: toggle(unfolded, key) }),
  })
  const index = new Map(data.items.map((x) => [x.id, x]))
  const filtered = data.items.filter((x) => !category || x.category === category)
  const groups = query.trim()
    ? groupSnapshots(
        state.hits.filter((x) => index.has(x.id)),
        view,
      )
    : groupSnapshots(browseRows(filtered, bySkill))
  const ids = new Set(groups.flat().map((hit) => hit.id))
  const hiddenNew =
    beforeScan &&
    !state.pending &&
    data.items.some((item) => !beforeScan.has(item.id) && !ids.has(item.id))
  const missing = selected && !state.pending && !ids.has(selected)
  const root = useRef<HTMLDivElement>(null)
  const restoring = useRef(true)
  useLayoutEffect(() => {
    if (!restoring.current || state.restoring) return
    restoring.current = false
    const node = root.current!
    const target =
      selected &&
      Array.from(node.querySelectorAll<HTMLButtonElement>('[data-hit]')).find((el) =>
        place.trigger ? el.dataset.hit === place.trigger : el.dataset.plugin === selected,
      )
    window.scrollTo(0, place.top ?? 0)
    if (
      document.activeElement === document.body ||
      document.activeElement?.id === 'content' ||
      selected
    )
      (target || node.querySelector('h1'))?.focus({ preventScroll: true })
    if (target) target.scrollIntoView({ block: 'nearest' })
  }, [state.restoring, view])
  const filter = (query: string, category: string) => {
    restoring.current = false
    setBeforeScan(undefined)
    update({ library: place.library, view, query, category })
  }
  function switchView(next: 'skills' | 'plugins') {
    if (next === view) return
    restoring.current = true
    update({
      library: place.library,
      view: next,
      query,
      category,
      ...place.other,
      other: { top: window.scrollY, unfolded },
    })
  }
  const reset = (
    <button className="link" onClick={() => filter('', '')}>
      清除筛选
    </button>
  )
  return (
    <div ref={root} className="plugin-list">
      <div className="catalog-heading">
        <div className="flex">
          {sidebar}
          <h1 tabIndex={-1} id="group-plugins">
            插件库
          </h1>
        </div>
        <button className="primary" onClick={() => setScanning(true)}>
          <ScanLine />
          扫描插件
        </button>
      </div>
      <div className="source-tabs plugin-tabs" role="group" aria-label="插件浏览方式">
        <button aria-pressed={!bySkill} onClick={() => switchView('plugins')}>
          按插件
        </button>
        <button aria-pressed={bySkill} onClick={() => switchView('skills')}>
          按 Skill
        </button>
      </div>
      <div className="collection-bar">
        <label className="finder plugin-finder">
          <Search />
          <input
            aria-label="搜索插件"
            placeholder={bySkill ? '搜索 Skill 名称、描述或文档' : '搜索插件、Skill、来源或文档'}
            autoComplete="off"
            value={composing ?? query}
            onCompositionStart={(e) => setComposing(e.currentTarget.value)}
            onCompositionEnd={(e) => {
              setComposing(undefined)
              filter(e.currentTarget.value, category)
            }}
            onChange={(e) => {
              if (composing !== undefined || (e.nativeEvent as InputEvent).isComposing)
                setComposing(e.target.value)
              else filter(e.target.value, category)
            }}
          />
        </label>
        <select
          aria-label="按分类筛选"
          value={category}
          onChange={(e) => filter(query, e.target.value)}
        >
          <option value="">全部分类</option>
          {Array.from(categories).map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </div>
      {missing && <p role="status">原快照已不在当前结果中</p>}
      {hiddenNew && (
        <p role="status">
          部分新增快照已被当前条件隐藏
          <button
            className="link"
            onClick={() => {
              setBeforeScan(undefined)
              update({ library: place.library, query: '', category: '' })
            }}
          >
            查看全部插件
          </button>
        </p>
      )}
      {(groups.length > 0 || state.incomplete) && (
        <div className="manage-sub plugin-count" role="status">
          <span>
            {state.incomplete ? '已找到 ' : ''}
            {groups.length} 个{bySkill ? '内部 Skill' : '插件'} · {ids.size} 份快照 ·{' '}
            {query.trim() ? '按相关性排列' : '按收录时间排列'}
          </span>
          {(query || category) && reset}
        </div>
      )}
      <SnapshotStatus state={state} />
      <SnapshotRows
        state={state}
        groups={groups}
        render={(hit) => {
          const x = index.get(hit.id)!
          return (
            <>
              <span className="plugin-symbol">
                <Puzzle />
              </span>
              <span className="plugin-meta">
                {bySkill ? (
                  <span className="plugin-summary">
                    <strong>
                      <Highlight words={terms(query)} text={hit.title} />
                    </strong>
                    <small>
                      {title(x)} · {origin(x)}
                    </small>
                    {hit.description && <span className="plugin-desc">{hit.description}</span>}
                  </span>
                ) : (
                  <Summary item={x} />
                )}
                {hit.members?.length ? <small>命中 Skill · {hit.members.join('、')}</small> : null}
                <small>
                  {[x.category, ...x.tags].filter(Boolean).join(' · ')}{' '}
                  {new Date(x.saved).toLocaleString()} · {x.id.slice(0, 10)}
                </small>
              </span>
              <ChevronRight />
            </>
          )
        }}
      />
      {!groups.length && !state.incomplete && (
        <div className="collection-empty">
          {data.items.length ? (
            <>
              <Search />
              <strong>
                {bySkill
                  ? query.trim() || category
                    ? '没有匹配的 Skill'
                    : '暂无内部 Skill'
                  : '没有匹配的插件'}
              </strong>
              {(query || category) && reset}
              {bySkill && (
                <button className="link" onClick={() => switchView('plugins')}>
                  切回按插件
                </button>
              )}
            </>
          ) : (
            <>
              <Puzzle />
              <strong>还没有收录插件</strong>扫描本机目录或粘贴 GitHub 链接，选择想保留的版本。
            </>
          )}
        </div>
      )}
      {scanning && (
        <ScanPlugins
          close={() => setScanning(false)}
          done={() => setScanning(false)}
          refresh={async () => {
            setBeforeScan(new Set(data.items.map((x) => x.id)))
            reload()
          }}
        />
      )}
    </div>
  )
}

export function Plugins(props: PageProps) {
  const { place, revision, back, sidebar } = props
  const [data, setData] = useState<Listing | undefined>(
    props.initial ? { items: [props.initial.item], errors: [] } : undefined,
  )
  const [error, setError] = useState('')
  const [attempt, retry] = useState(0)
  const reload = () => retry((n) => n + 1)
  const detail = place.id !== undefined
  useEffect(() => {
    if (props.initial) return
    const controller = new AbortController()
    setError('')
    api<Listing>('plugins/list', {}, controller.signal)
      .then((listing) => {
        if (!controller.signal.aborted) setData(listing)
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message)
      })
    return () => controller.abort()
  }, [revision, attempt])
  const item = data?.items.find((x) => x.id === place.id)
  const unavailable =
    !!error || (data && (detail ? !item : !data.items.length && data.errors.length > 0))
  useLayoutEffect(() => {
    if (detail || unavailable)
      document.querySelector<HTMLElement>('.plugin-page h1')?.focus({ preventScroll: true })
  }, [detail, item?.id, unavailable])
  return (
    <div className="plugin-page plugins collection">
      {(!data || unavailable) && (
        <div className="catalog-heading">
          <div className="flex">
            {sidebar}
            <h1 tabIndex={-1} id="group-plugins">
              插件库
            </h1>
          </div>
          {detail && (
            <Back go={back} busy={false}>
              {props.fromTask ? '返回任务清单' : place.fromSearch ? '返回搜索结果' : '返回插件库'}
            </Back>
          )}
        </div>
      )}
      {!data && !error && <p role="status">正在读取插件…</p>}
      {data?.errors.map((reason, i) => (
        <Warning key={i}>{reason}</Warning>
      ))}
      {unavailable ? (
        <Warning>
          {error || (detail ? '插件快照不可用，请检查该版本是否仍在本机。' : '无法读取插件快照。')}
          <button className="link" onClick={reload}>
            重试
          </button>
        </Warning>
      ) : (
        data &&
        (item ? (
          <Detail {...props} item={item} />
        ) : (
          <PluginList {...props} revision={revision + attempt} data={data} reload={reload} />
        ))
      )}
    </div>
  )
}
