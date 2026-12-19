import { type RefObject } from 'react'
import {
  ArrowRight,
  ChevronDown,
  Home,
  Inbox,
  Keyboard,
  LayoutGrid,
  LibraryBig,
  NotebookPen,
  Plus,
  RefreshCw,
  Search,
  Star,
  X,
} from 'lucide-react'
import { Mark, Books, Plane, Underline } from '../ui/Illustrations'
import { IconButton, sceneIcons } from '../ui/common'
import { kinds } from './model'
import { type Scope } from './Lookup'

const nav = [
  { id: 'home', name: '工作台', Icon: Home },
  { id: 'all', name: '资产库', Icon: LibraryBig },
  { id: 'favorites', name: '我的收藏', Icon: Star },
  { id: 'inbox', name: '收件箱', Icon: Inbox },
]
type HeaderProps = {
  page: string
  reading: boolean
  count: number
  status: '连接中' | '未连接' | '本地库'
  enabled: boolean
  go: (page: string) => void
  settings: () => void
  quick: () => void
  add: () => void
  refresh: () => void
  find: () => void
}
export function Header({
  page,
  reading,
  count,
  status,
  enabled,
  go,
  settings,
  quick,
  add,
  refresh,
  find,
}: HeaderProps) {
  const active = [...kinds, 'templates', 'history', 'recent', 'search', 'plugins'].some(
    (k) => k === page,
  )
    ? 'all'
    : page
  return (
    <header className="mast">
      <div className="frame topline">
        <div className="identity">
          <button className="brand" aria-label="AI Playbook 首页" onClick={() => go('home')}>
            <Mark />
            AI Playbook
          </button>
          <button
            className="switcher"
            title="本地资料库与偏好设置"
            aria-haspopup="dialog"
            onClick={settings}
          >
            <i className={'lamp ' + (status === '本地库' ? 'connected' : '')} />
            {status}
            <ChevronDown />
          </button>
        </div>
        <nav aria-label="主导航">
          {nav.map(({ id, name, Icon }) => (
            <button
              key={id}
              aria-current={active === id ? 'page' : undefined}
              aria-label={name}
              onClick={() => go(id)}
            >
              <Icon />
              {name}
              {id === 'inbox' && count > 0 && <span className="count">{count}</span>}
            </button>
          ))}
        </nav>
        <div className="quick-actions">
          {(page !== 'home' || reading) && (
            <IconButton className="reader-search" label="全库搜索" onClick={find}>
              <Search />
            </IconButton>
          )}
          <IconButton
            className={page === 'home' && !reading ? 'mobile-capture' : ''}
            label="快速记录"
            onClick={quick}
            disabled={!enabled}
          >
            <NotebookPen />
          </IconButton>
          <IconButton className="refresh" label="刷新资料库" onClick={refresh}>
            <RefreshCw />
          </IconButton>
          <IconButton className="keyboard" label="快捷键与使用说明" onClick={settings}>
            <Keyboard />
          </IconButton>
          <button className="primary new" aria-label="新建资产" onClick={add} disabled={!enabled}>
            <Plus />
            <span>新建资产</span>
          </button>
        </div>
      </div>
    </header>
  )
}

type FindProps = {
  scope: Scope
  update: (scope: Scope) => void
  input?: RefObject<HTMLInputElement | null>
  exit?: () => void
  submit?: () => void
  big?: boolean
}
function firstResult() {
  document.querySelector<HTMLButtonElement>('.result-set .entry')?.focus()
}
export function SearchBox({ scope, update, input, exit, submit, big = false }: FindProps) {
  const { page, query } = scope
  const global = page === 'home' || page === 'search'
  const label = global ? '搜索全部内容' : '当前列表内搜索'
  const hint =
    page === 'inbox'
      ? '搜索收件箱中的记录'
      : page === 'favorites'
        ? '搜索收藏的资产'
        : global
          ? '搜索提示词、SOP、Skill 或实践经验'
          : '在当前列表内搜索…'
  return (
    <form
      role="search"
      className={'finder' + (big ? ' prominent' : '')}
      onSubmit={(e) => {
        e.preventDefault()
        ;(submit || firstResult)()
      }}
    >
      <Search />
      <input
        ref={input}
        type="text"
        aria-label={label}
        autoComplete="off"
        placeholder={hint}
        value={query}
        onChange={(e) => update({ ...scope, query: e.target.value })}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            firstResult()
          }
          if (e.key === 'Escape' && !exit) {
            e.preventDefault()
            e.stopPropagation()
            if (query) update({ ...scope, query: '' })
            else e.currentTarget.blur()
          }
        }}
      />
      {query ? (
        <IconButton
          label="清空搜索词"
          onClick={() => {
            update({ ...scope, query: '' })
            input?.current?.focus()
          }}
        >
          <X />
        </IconButton>
      ) : (
        !exit && <kbd>⌘ K</kbd>
      )}
      {exit ? (
        <IconButton label="退出全库搜索" onClick={exit}>
          <X />
        </IconButton>
      ) : (
        <button className="submit-search" aria-label={big ? '进入资产库搜索' : '定位搜索结果'}>
          <ArrowRight />
        </button>
      )}
    </form>
  )
}

export function Scenes({ scope, update, side = false }: FindProps & { side?: boolean }) {
  const selected = scope.filters.scenes || []
  return (
    <div className={side ? 'scene-list' : 'scene-rail'} role="group" aria-label="按场景查看">
      {['', ...Object.keys(sceneIcons)].map((scene) => {
        if (side && !scene) return null
        const Icon = scene ? sceneIcons[scene as keyof typeof sceneIcons] : LayoutGrid
        const on = scene ? selected.includes(scene) : !selected.length
        const scenes = !scene ? [] : on ? selected.filter((x) => x !== scene) : [...selected, scene]
        return (
          <button
            key={scene}
            aria-pressed={on}
            onClick={() => update({ ...scope, filters: { ...scope.filters, scenes } })}
          >
            <Icon />
            {scene || '全部场景'}
          </button>
        )
      })}
    </div>
  )
}
export function Hero(props: FindProps) {
  return (
    <div className="hero">
      <div className="frame hero-stage">
        <Books />
        <Plane />
        <h1 aria-label="今天想复用什么经验？">
          今天想
          <span>
            复用
            <Underline />
          </span>
          什么经验？
        </h1>
        <SearchBox {...props} big />
        <Scenes {...props} />
      </div>
    </div>
  )
}
