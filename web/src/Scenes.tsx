import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from 'react'
import {
  ArrowUp,
  ArrowDown,
  ChevronDown,
  CircleDashed,
  LayoutGrid,
  Plus,
  Shapes,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import { sceneIcons } from '../ui/common'
import { catalog, sceneKey, sceneLabel, type Preferences } from '../shared/scenes.mjs'
import { unique } from '../shared/markdown.mjs'
import { Dialog } from './Reader'
import { TaskError, useTasks } from './TaskLibrary'
import type { Scope } from './Lookup'
import type { Note } from './model'

const presets = Object.keys(sceneIcons)
const empty: Preferences = { custom: [], order: [] }
function read(key: string) {
  try {
    const raw = localStorage.getItem(key)
    if (raw === null) return { prefs: empty, warning: '' }
    const prefs: Preferences = JSON.parse(raw)
    for (const list of [prefs.custom, prefs.order]) {
      if (
        !Array.isArray(list) ||
        list.some((x) => typeof x !== 'string' || !x.trim()) ||
        unique(list).length !== list.length
      )
        throw Error()
    }
    return { prefs, warning: '' }
  } catch {
    return { prefs: empty, warning: '无法读取本机场景偏好，已按资料库内容和预设显示。' }
  }
}

function useCatalog(libraryId: string, notes: Note[], manage: () => void) {
  const key = 'playbook-scenes-' + libraryId
  const [{ prefs, warning }, set] = useState(() => read(key))
  useEffect(() => {
    function updated(e: StorageEvent) {
      if (e.key === key || e.key === null) set(read(key))
    }
    window.addEventListener('storage', updated)
    return () => window.removeEventListener('storage', updated)
  }, [key])
  const { combos } = useTasks()
  const data = useMemo(
    () =>
      catalog(
        notes,
        presets,
        prefs,
        combos.items.map((item) => item.scene),
      ),
    [notes, prefs, combos.list],
  )
  function save(next: Preferences) {
    try {
      localStorage.setItem(key, JSON.stringify(next))
      set({ prefs: next, warning: '' })
    } catch {
      set({ prefs: next, warning: '场景偏好未保存，仅在本次打开期间有效。资料库内容不受影响。' })
    }
  }
  return { ...data, names: data.scenes.map((x) => x.name), prefs, warning, save, manage }
}
const Context = createContext<ReturnType<typeof useCatalog> | null>(null)
export function SceneProvider({
  libraryId,
  notes,
  manage,
  children,
}: {
  libraryId: string
  notes: Note[]
  manage: () => void
  children: ReactNode
}) {
  const value = useCatalog(libraryId, notes, manage)
  return <Context.Provider value={value}>{children}</Context.Provider>
}
export const useScenes = () => useContext(Context)!

export function chooseScene(scope: Scope, name?: string): Scope {
  const prior = scope.filters.scenes || []
  const has = (s: string) => name !== undefined && sceneKey(name) === sceneKey(s)
  const scenes = !name ? [] : prior.some(has) ? prior.filter((x) => !has(x)) : [...prior, name]
  return {
    ...scope,
    unassigned: name === undefined && !scope.unassigned,
    filters: { ...scope.filters, scenes },
  }
}

export function Scenes({
  scope,
  update,
  side = false,
}: {
  scope: Scope
  update: (s: Scope) => void
  side?: boolean
}) {
  const { scenes, unassigned, total, manage, warning } = useScenes()
  const [expanded, setExpanded] = useState(false)
  const selected = scope.filters.scenes || []
  const on = (name: string) => selected.some((x) => sceneKey(name) === sceneKey(x))
  const used = scenes.filter((x) => x.count)
  return (
    <div className={side ? 'scene-list' : 'scene-rail'} role="group" aria-label="按场景查看">
      {!side && (
        <button
          aria-description={total + ' 项正式资产'}
          aria-pressed={!selected.length && !scope.unassigned}
          onClick={() => update(chooseScene(scope, ''))}
        >
          <LayoutGrid />
          全部场景<small aria-hidden>{total}</small>
        </button>
      )}
      {used.map(({ name, count }, i) => {
        if (!side && !expanded && i >= 5 && !on(name)) return null
        const Icon = Object.hasOwn(sceneIcons, name)
          ? sceneIcons[name as keyof typeof sceneIcons]
          : Shapes
        return (
          <button
            key={name}
            aria-description={count + ' 项正式资产'}
            aria-pressed={on(name)}
            onClick={() => update(chooseScene(scope, name))}
          >
            <Icon />
            <span>{sceneLabel(name)}</span>
            <small aria-hidden>{count}</small>
          </button>
        )
      })}
      <button
        aria-description={unassigned + ' 项正式资产'}
        aria-pressed={!!scope.unassigned}
        onClick={() => update(chooseScene(scope))}
      >
        <CircleDashed />
        未设场景<small aria-hidden>{unassigned}</small>
      </button>
      {!side && used.length > 5 && (
        <button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? '收起场景' : '展开全部场景'}
          <ChevronDown />
        </button>
      )}
      <button className="scene-manage" onClick={manage} aria-haspopup="dialog">
        <SlidersHorizontal />
        管理场景
      </button>
      {warning && (
        <small className="scene-warning" role="status">
          {warning}
        </small>
      )}
    </div>
  )
}

export function SceneManager({
  close,
  associate,
}: {
  close: () => void
  associate: (name: string) => void
}) {
  const { names, scenes, prefs, save, warning } = useScenes()
  const { forScene, open, combos } = useTasks()
  const [value, setValue] = useState(''),
    [message, setMessage] = useState('')
  const created = useRef('')
  useLayoutEffect(() => {
    if (!created.current) return
    const target = Array.from(document.querySelectorAll<HTMLButtonElement>('.scene-link')).find(
      (el) => el.dataset.scene === created.current,
    )
    created.current = ''
    target?.focus()
    target?.scrollIntoView({ block: 'nearest' })
  }, [names])
  function move(i: number, direction: number) {
    const order = [...names]
    const [name] = order.splice(i, 1)
    order.splice(i + direction, 0, name)
    save({ ...prefs, order })
    setMessage(name + ' 已移至第 ' + (i + direction + 1) + ' 位')
  }
  return (
    <Dialog close={close}>
      <h2>管理场景</h2>
      <p className="help">调整本机顺序和候选。关联资产后，场景会显示在首页。</p>
      <form
        className="new-scene"
        onSubmit={(event) => {
          event.preventDefault()
          const name = value.trim()
          if (!name) return setMessage('请输入场景名称')
          if (names.some((x) => sceneKey(x) === sceneKey(name))) return setMessage('已有同名场景')
          save({ ...prefs, custom: [...prefs.custom, name] })
          setValue('')
          setMessage('已添加「' + name + '」')
          created.current = name
        }}
      >
        <input
          aria-label="场景名称"
          placeholder="例如，短片制作"
          data-first
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <button className="primary" disabled={!value.trim()}>
          <Plus />
          添加场景
        </button>
      </form>
      {warning && (
        <p className="scene-warning" role="alert">
          {warning}
        </p>
      )}
      <p className="help" role="status">
        {message || '排序不会改写资产。'}
      </p>
      <TaskError source="combos" />
      <ol className="scene-settings">
        {scenes.map(({ name, count, custom }, i) => (
          <li key={name}>
            <span>
              {sceneLabel(name)}
              <small>{count} 项</small>
            </span>
            <div className="scene-ops">
              <button
                className="link scene-link"
                data-scene={name}
                aria-label={'关联资产「' + name + '」'}
                onClick={() => associate(name)}
              >
                关联资产
              </button>
              <button
                className="link scene-link task-entry"
                data-task-scene={name}
                aria-label={'任务组合「' + name + '」'}
                onClick={() => open({ scene: name, manager: true })}
              >
                任务组合{' '}
                <span>{combos.error ? '!' : combos.list ? forScene(name).length : '…'}</span>
              </button>
            </div>
            {([-1, 1] as const).map((delta) => {
              const label = (delta < 0 ? '上移' : '下移') + '「' + name + '」'
              const Icon = delta < 0 ? ArrowUp : ArrowDown
              const disabled = i + delta < 0 || i + delta >= names.length
              return (
                <button
                  key={delta}
                  className="icon"
                  aria-label={label}
                  title={label}
                  aria-disabled={disabled}
                  onClick={() => {
                    if (!disabled) move(i, delta)
                  }}
                >
                  <Icon />
                </button>
              )
            })}
            {custom ? (
              <button
                className="icon"
                title="移除候选"
                aria-label={'移除「' + name + '」'}
                onClick={() => {
                  if (count)
                    return setMessage('仍有 ' + count + ' 项资产使用此场景，请先核对关联条目。')
                  save({
                    custom: prefs.custom.filter((x) => x !== name),
                    order: prefs.order.filter((x) => sceneKey(x) !== sceneKey(name)),
                  })
                  setMessage(
                    forScene(name).length
                      ? '已移除候选「' + name + '」，任务组合仍可在这里查看。'
                      : '已移除「' + name + '」',
                  )
                }}
              >
                <X />
              </button>
            ) : (
              <span className="scene-kept">{count || forScene(name).length ? '在用' : '预设'}</span>
            )}
          </li>
        ))}
      </ol>
      <div className="dialog-foot">
        <button className="primary" onClick={close}>
          完成
        </button>
      </div>
    </Dialog>
  )
}
