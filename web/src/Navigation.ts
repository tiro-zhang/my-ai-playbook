import { useLayoutEffect, useRef, useState } from 'react'
import { initial, type Scope } from './Lookup'
import { kinds, type Note } from './model'
import { destination, slug } from '../shared/markdown.mjs'

type Place = { path: string; anchor?: string; top: number }
type Trail = { past: Place[]; current?: Place; future: Place[]; selected?: string }
type View = { scope: Scope; trail: Trail; full: boolean }
type Snapshot = View & { top: number; scroll: number; grid: boolean }
type Location = View & { prior?: Snapshot }
const blank: Trail = { past: [], future: [] }
const routes = [
  'home',
  'all',
  'history',
  'recent',
  'favorites',
  'templates',
  'inbox',
  'search',
  ...kinds,
]
const paper = () => document.querySelector<HTMLElement>('.paper')
const listing = () => document.querySelector<HTMLElement>('.listing')
const pos = (trail: Trail) =>
  trail.current && { ...trail.current, anchor: undefined, top: paper()?.scrollTop || 0 }

function address(view: View) {
  const path = view.trail.current?.path
  return path ? '#read/' + encodeURIComponent(path) : '#' + view.scope.page
}
function start(): Location {
  const previous = window.history.state?.playbook as Location | undefined
  if (previous && address(previous) === location.hash) return previous
  const [page, path] = location.hash.slice(1).split('/')
  if (page === 'read' && path) {
    try {
      const item = decodeURIComponent(path)
      return {
        scope: initial('all'),
        trail: { ...blank, current: { path: item, top: 0 }, selected: item },
        full: false,
      }
    } catch {}
  }
  return { scope: initial(routes.includes(page) ? page : 'home'), trail: blank, full: false }
}

export function useNavigation(
  byPath: Map<string, Note>,
  ready: boolean,
  remember: (path: string) => void,
  notify: (text: string) => void,
) {
  const [view, setView] = useState<Location>(start)
  const [grid, setGrid] = useState(() => {
    try {
      return localStorage.view === 'grid'
    } catch {
      return false
    }
  })
  const search = useRef<HTMLInputElement>(null)
  const { scope, trail, full, prior } = view
  const { page } = scope
  const current = trail.current
  const active = current && byPath.get(current.path)
  const restore = useRef<Snapshot | undefined>(undefined)
  const origin = useRef(0)

  function snapshot(): Snapshot {
    return {
      scope,
      trail: { ...trail, current: pos(trail) },
      full,
      grid,
      top: window.scrollY,
      scroll: listing()?.scrollTop || 0,
    }
  }
  function writeHistory(state: Location, push = false) {
    // Store navigation data only. The public fragment contains no search text or document body.
    const method = push ? 'pushState' : 'replaceState'
    window.history[method]({ playbook: state }, '', address(state))
  }
  function navigate(next: Location, push = true) {
    if (push && address(view) !== address(next)) {
      writeHistory({ ...snapshot(), prior })
      writeHistory(next, true)
    }
    setView(next)
  }
  function go(dest: string, state = '', filters?: Scope['filters']) {
    const next = initial(dest, state)
    if (filters) next.filters = filters
    navigate({ scope: next, trail: blank, full: false })
    window.scrollTo(0, 0)
    listing()?.scrollTo(0, 0)
  }
  function update(next: Scope) {
    setView({ ...view, scope: next })
    listing()?.scrollTo(0, 0)
  }
  function chooseGrid(next: boolean) {
    setGrid(next)
    try {
      localStorage.view = next ? 'grid' : 'list'
    } catch {
      notify('浏览器暂时无法保存视图偏好')
    }
  }
  function beginSearch(keep = false) {
    if (page !== 'search') {
      const next = keep ? { ...scope, page: 'search' } : initial('search')
      navigate({ scope: next, trail: blank, full: false, prior: snapshot() })
      window.scrollTo(0, 0)
    } else if (current) setView({ ...view, trail: blank, full: false })
    requestAnimationFrame(() => {
      search.current?.focus()
      search.current?.select()
    })
  }
  function exit() {
    if (!prior) return go('home')
    restore.current = prior
    setGrid(prior.grid)
    navigate({ scope: prior.scope, trail: prior.trail, full: prior.full }, false)
  }
  function open(n: Note, anchor?: string, linked = false, visit = true) {
    if (visit) remember(n.path)
    if (!current) origin.current = window.scrollY
    const here = pos(trail)
    const next = {
      past: here ? [...trail.past, here] : [],
      current: { path: n.path, anchor, top: 0 },
      future: [],
      selected: linked ? trail.selected : n.path,
    }
    navigate({ ...view, trail: next })
    if (!current) window.scrollTo(0, 0)
  }
  function follow(href: string) {
    const path = current && destination(current.path, href)
    const target = path && byPath.get(path)
    let anchor
    try {
      anchor = slug(decodeURIComponent(href.split('#').slice(1).join('#')))
    } catch {
      return notify('链接不可用 ' + href)
    }
    if (!target && path && path.endsWith('.md')) return notify('目标已移走或不可用 · ' + path)
    if (!target || (anchor && !target.info.headings.some((h) => h.anchor === anchor)))
      return notify('目标不可用 ' + (href || '无效链接'))
    open(target, anchor, true, target !== active)
  }
  function travel(side: 'past' | 'future') {
    const other = side === 'past' ? 'future' : 'past'
    const item = trail[side].at(-1)
    if (!item || !current) return
    navigate(
      {
        ...view,
        trail: {
          ...trail,
          [side]: trail[side].slice(0, -1),
          [other]: [...trail[other], pos(trail)!],
          current: item,
        },
      },
      false,
    )
  }
  function closeReader() {
    navigate({ ...view, trail: blank, full: false }, false)
    requestAnimationFrame(() => {
      window.scrollTo(0, origin.current)
      const entry = Array.from(
        document.querySelectorAll<HTMLButtonElement>('button[data-path]'),
      ).find((el) => el.dataset.path === trail.selected)
      const target = entry || document.querySelector<HTMLElement>('.catalog-heading h1, #content')
      target?.focus({ preventScroll: true })
      entry?.scrollIntoView({ block: 'nearest' })
    })
  }
  function expand() {
    setView({ ...view, full: !full })
  }
  useLayoutEffect(() => {
    const pop = () => {
      const next = start()
      const saved = window.history.state?.playbook
      if (typeof saved?.scroll === 'number') restore.current = saved
      setView(next)
    }
    window.addEventListener('popstate', pop)
    return () => window.removeEventListener('popstate', pop)
  }, [])
  useLayoutEffect(() => {
    if (ready) writeHistory(view)
  }, [view, ready])
  useLayoutEffect(() => {
    if (!ready) return
    const previous = restore.current
    if (previous) {
      listing()?.scrollTo(0, previous.scroll)
      window.scrollTo(0, previous.top)
      restore.current = undefined
    }
    const el = paper()
    if (!current || !el) return
    const i = active?.info.headings.findIndex((h) => h.anchor === current.anchor) ?? -1
    el.focus({ preventScroll: true })
    el.scrollTop = current.top
    if (i === 0 && active?.info.headings[i]?.level === 1) el.scrollTop = 0
    else if (i >= 0)
      el.querySelectorAll('.markdown > :is(h1,h2,h3,h4,h5,h6)')[i]?.scrollIntoView({
        block: 'start',
      })
  }, [current, page, ready])
  return {
    scope,
    trail,
    full,
    current,
    active,
    search,
    grid,
    chooseGrid,
    go,
    update,
    beginSearch,
    exit,
    open,
    follow,
    travel,
    closeReader,
    expand,
  }
}
