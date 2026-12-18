import { type ReactNode } from 'react'
import {
  ArrowUpRight,
  ArrowRight,
  Braces,
  Bookmark,
  Boxes,
  CheckCheck,
  ChevronDown,
  Copy,
  Keyboard,
  LayoutGrid,
  Lightbulb,
  ListChecks,
  MessagesSquare,
  NotebookPen,
  Plus,
  Search,
  Star,
  ToolCase,
  X,
  Files,
  Inbox,
  LibraryBig,
  Home,
} from 'lucide-react'
import { Mark, Books, Plane, Underline } from '../ui/Illustrations'
import { scenes, asMarkdown, when, isAsset, hasVariables, type Entry } from './library'
import { modeNames, type UI } from './useWorkspace'

export const visuals = {
  提示词: { Icon: MessagesSquare, tone: 'blue' },
  SOP: { Icon: ListChecks, tone: 'green' },
  Skill: { Icon: Boxes, tone: 'violet' },
  工具经验: { Icon: ToolCase, tone: 'orange' },
  案例复盘: { Icon: Files, tone: 'rose' },
  通用原则: { Icon: Lightbulb, tone: 'gold' },
  随手记: { Icon: NotebookPen, tone: 'slate' },
}
import { sceneIcons, IconButton } from '../ui/common'
export { IconButton }
export const navItems = [
  { page: 'home', name: '工作台', Icon: Home },
  { page: 'library', name: '资产库', Icon: LibraryBig },
  { page: 'starred', name: '我的收藏', Icon: Star },
  { page: 'inbox', name: '收件箱', Icon: Inbox },
] as const

export function Header({ ui }: { ui: UI }) {
  const { route, mode, move, popup } = ui
  return (
    <header className="mast">
      <div className="frame topline">
        <div className="identity">
          <button className="brand" aria-label="AI Playbook 首页" onClick={() => move({ page: 'home' })}>
            <Mark />
            AI Playbook
          </button>
          <button
            className="switcher"
            title="切换体验库"
            aria-haspopup="dialog"
            onClick={() => popup({ view: 'preferences' })}
          >
            {modeNames[mode]}
            <ChevronDown />
          </button>
        </div>
        <nav aria-label="主导航">
          {navItems.map(({ page, name, Icon }) => (
            <button
              key={page}
              aria-current={route.page === page ? 'page' : undefined}
              onClick={() => move({ page })}
            >
              <Icon />
              {name}
              {page === 'inbox' && ui.todo.length > 0 && <span className="count">{ui.todo.length}</span>}
            </button>
          ))}
        </nav>
        <div className="quick-actions">
          {route.page === 'read' && (
            <IconButton className="reader-search" label="搜索资产" onClick={ui.focusSearch}>
              <Search />
            </IconButton>
          )}
          {
            <IconButton
              className={route.page === 'home' ? 'mobile-capture' : ''}
              label="随手记"
              onClick={() => popup({ view: 'capture' })}
            >
              <NotebookPen />
            </IconButton>
          }
          <IconButton
            label="快捷键与使用说明"
            onClick={() => popup({ view: 'keyboard' })}
            className="keyboard"
          >
            <Keyboard />
          </IconButton>
          <button className="primary new" aria-label="新建资产" onClick={() => popup({ view: 'edit' })}>
            <Plus />
            <span>新建资产</span>
          </button>
        </div>
      </div>
    </header>
  )
}
export function SearchBox({ ui, big = false }: { ui: UI; big?: boolean }) {
  const { query = '', page } = ui.route
  const placeholder =
    page === 'inbox'
      ? '搜索收件箱中的记录'
      : page === 'starred'
        ? '搜索收藏的资产'
        : '搜索提示词、SOP、Skill 或实践经验'
  const reset = () => {
    ui.filter({ query: '' })
    ui.search.current?.focus()
  }
  return (
    <form
      role="search"
      className={'finder' + (big ? ' prominent' : '')}
      onSubmit={(e) => {
        e.preventDefault()
        if (page === 'home') ui.move({ ...ui.route, page: 'library' })
        else document.querySelector<HTMLButtonElement>('.result-set .row-main')?.focus()
      }}
    >
      <Search />
      <input
        ref={ui.search}
        type="text"
        aria-label="搜索"
        value={query}
        autoComplete="off"
        placeholder={placeholder}
        onChange={(e) => ui.filter({ query: e.target.value })}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Escape') {
            e.preventDefault()
            if (query) reset()
            else ui.search.current?.blur()
          }
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            document.querySelector<HTMLButtonElement>('.result-set .row-main')?.focus()
          }
        }}
      />
      {query ? (
        <IconButton label="清空搜索词" onClick={reset}>
          <X />
        </IconButton>
      ) : (
        <kbd>⌘ K</kbd>
      )}
      <button className="submit-search" aria-label={page === 'home' ? '进入资产库搜索' : '定位搜索结果'}>
        <ArrowRight />
      </button>
    </form>
  )
}
export function Scenes({ ui }: { ui: UI }) {
  return (
    <div className="scene-rail" role="group" aria-label="按场景查看">
      {[undefined, ...scenes].map((scene) => {
        const Icon = scene ? sceneIcons[scene] : LayoutGrid
        return (
          <button
            key={scene || 'all'}
            aria-pressed={ui.route.scene === scene}
            onClick={() => ui.filter({ scene })}
          >
            <Icon />
            {scene || '全部场景'}
          </button>
        )
      })}
    </div>
  )
}
export function Hero({ ui }: { ui: UI }) {
  return (
    <div className="hero">
      <div className="frame hero-stage">
        <Books />
        <Plane />
        <h1>
          今天想
          <span>
            复用
            <Underline />
          </span>
          什么经验？
        </h1>
        <SearchBox ui={ui} big />
        <Scenes ui={ui} />
      </div>
    </div>
  )
}
export function Badge({ entry: n, compact = false }: { entry: Entry; compact?: boolean }) {
  const { Icon, tone } = visuals[n.kind]
  return (
    <span className={'kind ' + tone}>
      <i>
        <Icon />
      </i>
      {!compact && n.kind}
    </span>
  )
}
export function StarButton({ entry, ui }: { entry: Entry; ui: UI }) {
  const on = ui.data.stars.includes(entry.id)
  return (
    <IconButton
      label={(on ? '取消收藏' : '收藏') + '「' + entry.title + '」'}
      className={'favorite ' + (on ? 'chosen' : '')}
      pressed={on}
      onClick={() => ui.toggleStar(entry)}
    >
      <Star />
    </IconButton>
  )
}
export const copyWhat = (e: Entry) =>
  e.kind === '提示词' && e.snippet
    ? '复制提示词'
    : e.kind === 'Skill' && e.snippet
      ? '复制 Skill'
      : '复制全文'
export function copyEntry(ui: UI, n: Entry) {
  return ui.copy(
    (n.kind === '提示词' || n.kind === 'Skill') && n.snippet ? n.snippet : asMarkdown(n),
    copyWhat(n).replace('复制', '已复制'),
  )
}
export function Card({ entry: n, ui }: { entry: Entry; ui: UI }) {
  const steps = n.steps?.length || 0
  const progress = ui.data.progress[n.id]?.length || 0
  const run = steps > 0 && n.kind === 'SOP'
  const fill = hasVariables(n)
  return (
    <article className={'asset-card ' + visuals[n.kind].tone}>
      <div className="flex between">
        <Badge entry={n} />
        <StarButton entry={n} ui={ui} />
      </div>
      <h3>
        <button className="stretch" onClick={() => ui.open(n)}>
          {n.title}
        </button>
      </h3>
      <p>{n.summary}</p>
      <div className="card-actions">
        <span>
          {run
            ? progress === steps
              ? '已完成'
              : progress
                ? progress + ' / ' + steps + ' 步'
                : steps + ' 个步骤'
            : n.tools[0] || n.scenes[0] || n.kind}
        </span>
        {run ? (
          <button className="mini-action" onClick={() => ui.open(n)}>
            {progress === steps ? '查看步骤' : progress ? '继续执行' : '开始执行'}
            <ArrowUpRight />
          </button>
        ) : (
          <button
            className="mini-action"
            onClick={() => (fill ? ui.popup({ view: 'fill', entry: n }) : copyEntry(ui, n))}
          >
            {fill ? (
              <>
                <Braces />
                填入变量
              </>
            ) : (
              <>
                <Copy />
                {copyWhat(n)}
              </>
            )}
          </button>
        )}
      </div>
    </article>
  )
}
export function Highlight({ value, words }: { value: string; words: string[] }) {
  if (!words.length) return <>{value}</>
  const out: ReactNode[] = []
  const lower = value.toLowerCase()
  let start = 0
  while (start < value.length) {
    const hit = words
      .map((w) => ({ i: lower.indexOf(w, start), len: w.length }))
      .filter((h) => h.i >= 0)
      .sort((a, b) => a.i - b.i || b.len - a.len)[0]
    if (!hit) break
    out.push(value.slice(start, hit.i), <mark key={hit.i}>{value.slice(hit.i, hit.i + hit.len)}</mark>)
    start = hit.i + hit.len
  }
  return (
    <>
      {out}
      {value.slice(start)}
    </>
  )
}
function excerpt(e: Entry, words: string[]) {
  const others = [...e.scenes, ...e.tags, ...e.tools].join(' · ')
  const text = [e.body.startsWith(e.summary) ? '' : e.summary, e.snippet, ...(e.steps || []), e.body]
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
  const hits = words.filter((w) => !e.title.toLowerCase().includes(w))
  const bodyOnly = hits.filter((w) => !others.toLowerCase().includes(w))
  const start = Math.max(0, text.toLowerCase().indexOf(bodyOnly[0] || '') - 18)
  return (start > 0 ? '…' : '') + text.slice(start, start + 110) + (start + 110 < text.length ? '…' : '')
}
function RecordTime({ at, viewed }: { at: number; viewed: boolean }) {
  const date = new Date(at)
  return (
    <time dateTime={date.toISOString()} title={(viewed ? '浏览于 ' : '更新于 ') + date.toLocaleString()}>
      {when(at)}
    </time>
  )
}
export function Rows({
  ui,
  items,
  words = [],
  detailed = false,
  viewed = false,
}: {
  ui: UI
  items: Entry[]
  words?: string[]
  detailed?: boolean
  viewed?: boolean
}) {
  return (
    <div className={'rows' + (detailed ? ' detailed' : '')}>
      {items.map((n) => (
        <article key={n.id} className="asset-row">
          <button className="row-main" onClick={() => ui.open(n)}>
            <Badge entry={n} compact />
            <span className="row-text">
              <b>
                <Highlight value={n.title} words={words} />
              </b>
              {detailed && (
                <span className="extract">
                  <Highlight words={words} value={excerpt(n, words)} />
                </span>
              )}
              <small>
                <Highlight
                  words={words}
                  value={(detailed
                    ? [n.kind, ...n.tools, ...n.scenes, ...n.tags.map((x) => '#' + x)]
                    : [n.kind, n.tools[0] || n.scenes[0]]
                  )
                    .filter(Boolean)
                    .join('  ·  ')}
                />
              </small>
            </span>
            {!detailed && <span className="label">{n.scenes[0] || '未分类'}</span>}
            <RecordTime at={viewed ? (ui.data.viewed[n.id] ?? n.updated) : n.updated} viewed={viewed} />
          </button>
          {isAsset(n) ? (
            <>
              <StarButton entry={n} ui={ui} />
              <IconButton label={copyWhat(n) + '「' + n.title + '」'} onClick={() => copyEntry(ui, n)}>
                <Copy />
              </IconButton>
            </>
          ) : ui.organized.has(n.id) ? (
            <button className="success" onClick={() => ui.open(n)}>
              <CheckCheck />
              已整理
            </button>
          ) : (
            <button className="link" onClick={() => ui.popup({ view: 'edit', source: n, kind: 'SOP' })}>
              整理
              <ArrowRight />
            </button>
          )}
        </article>
      ))}
    </div>
  )
}
export function Empty({
  ui,
  title = '还没有资产',
  hint = '可以先写一条记录，或打开示例库体验完整流程。',
  action,
}: {
  ui: UI
  title?: string
  hint?: string
  action?: ReactNode
}) {
  return (
    <div className="empty">
      <Bookmark />
      <h3>{title}</h3>
      <p>{hint}</p>
      {action || (
        <div className="flex">
          <button className="primary" onClick={() => ui.popup({ view: 'edit' })}>
            新建资产
          </button>
          {ui.mode === 'blank' && (
            <button className="secondary" onClick={() => ui.changeMode('demo')}>
              打开示例库
            </button>
          )}
        </div>
      )}
    </div>
  )
}
