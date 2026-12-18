import { useState, useEffect, useRef } from 'react'
import {
  example,
  blank,
  shortTitle,
  isAsset,
  type Entry,
  type State,
  type Mode,
  type Scene,
  type Kind,
} from './library'

export type Page = 'home' | 'library' | 'starred' | 'inbox' | 'read'
export type Route = {
  page: Page
  id?: string
  query?: string
  scene?: Scene
  type?: string
  tool?: string
  tag?: string
  done?: string
}
type Overlay =
  | { view: 'preferences' | 'keyboard' | 'capture' | 'statistics' }
  | { view: 'edit'; entry?: Entry; source?: Entry; kind?: Kind }
  | { view: 'handoff' | 'fill'; entry: Entry }

const storage = 'playbook-preview-1.'
const validId = (id: string) => /^[\w-]+$/.test(id)
const modes: Mode[] = ['demo', 'blank']
export const modeNames = { demo: '示例库', blank: '空白体验库' }
export function uniqueId() {
  return crypto.randomUUID()
}
function initial(): { mode: Mode; route: Route } {
  const [parts, query] = location.hash.slice(1).split('?')
  const [mode, page, id] = parts.split('/')
  if (!modes.includes(mode as Mode)) return { mode: 'demo', route: { page: 'home' } }
  const view: Page = ['home', 'library', 'starred', 'inbox', 'read'].includes(page)
    ? (page as Page)
    : 'home'
  const filters: Route = { page: view }
  for (const [key, value] of new URLSearchParams(query)) {
    if (['query', 'scene', 'type', 'tag', 'tool', 'done'].includes(key) && value)
      Object.assign(filters, { [key]: value })
  }
  return { mode: mode as Mode, route: { ...filters, id: id && validId(id) ? id : undefined } }
}
function url(mode: Mode, r: Route) {
  const { page, id, ...rest } = r
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(rest)) if (value) params.set(key, value)
  return '#' + mode + '/' + page + (id ? '/' + id : '') + (params.size ? '?' + params : '')
}
function load(mode: Mode) {
  try {
    const value = localStorage.getItem(storage + mode)
    if (value) {
      const d = JSON.parse(value)
      if (
        Array.isArray(d.entries) &&
        Array.isArray(d.recent) &&
        Array.isArray(d.stars) &&
        d.progress &&
        typeof d.note === 'string'
      )
        return { ...d, viewed: d.viewed ?? {} } as State
    }
  } catch {}
  return mode === 'demo' ? example() : blank()
}
export function useWorkspace() {
  const [loc, setLoc] = useState(initial)
  const { mode, route } = loc
  const [stores, setStores] = useState(() => ({ demo: load('demo'), blank: load('blank') }))
  const data = stores[mode]
  const [storageFailed, setStorageFailed] = useState(false)
  const [manual, setManual] = useState<string>()
  const [overlay, show] = useState<Overlay>()
  const [toast, setToast] = useState('')
  const [recentTab, setRecentTab] = useState<'最近浏览' | '最近更新'>('最近浏览')
  const timer = useRef(0)
  const copySeq = useRef(0)
  const search = useRef<HTMLInputElement>(null)
  const [back, setBack] = useState(() => !!history.state?.preview)
  const map = new Map(data.entries.map((e) => [e.id, e]))
  const assets = data.entries.filter(isAsset)
  const inbox = data.entries.filter((e) => !isAsset(e))
  const organized = new Set(assets.map((e) => e.source).filter(Boolean))
  const todo = inbox.filter((e) => !organized.has(e.id))
  const starred = data.stars.flatMap((id) => map.get(id) || []).filter(isAsset)
  const recent = data.recent.flatMap((id) => map.get(id) || [])
  useEffect(() => {
    try {
      const value = JSON.stringify(data)
      if (localStorage.getItem(storage + mode) !== value) localStorage.setItem(storage + mode, value)
      setStorageFailed(false)
    } catch {
      setStorageFailed(true)
    }
  }, [data, mode])
  useEffect(() => {
    if (!location.hash) history.replaceState({}, '', url(mode, route))
    function pop() {
      show(undefined)
      setManual(undefined)
      copySeq.current++
      setLoc(initial())
      setBack(!!history.state?.preview)
      setToast('')
    }
    function sync(e: StorageEvent) {
      const changed = modes.find((m) => storage + m === e.key)
      if (!changed || !e.newValue) return
      const next = load(changed)
      setStores((prev) => ({ ...prev, [changed]: next }))
    }
    window.addEventListener('storage', sync)
    window.addEventListener('popstate', pop)
    return () => {
      window.removeEventListener('popstate', pop)
      window.removeEventListener('storage', sync)
      clearTimeout(timer.current)
    }
  }, [])
  function update(change: Partial<State>) {
    setStores((prev) => ({ ...prev, [mode]: { ...prev[mode], ...change } }))
  }
  function tell(text: string) {
    clearTimeout(timer.current)
    setToast(text)
    timer.current = window.setTimeout(() => setToast(''), 2500)
  }
  function move(next: Route, replace = false, nextMode = mode) {
    const target = url(nextMode, next)
    if (replace) history.replaceState(history.state, '', target)
    else if (location.hash !== target) history.pushState({ preview: true }, '', target)
    setLoc({ mode: nextMode, route: next })
    setBack(!!history.state?.preview)
    setToast('')
    if (!replace) {
      show(undefined)
      copySeq.current++
      window.scrollTo(0, 0)
      requestAnimationFrame(() =>
        document.querySelector<HTMLElement>('#content')?.focus({ preventScroll: true }),
      )
    }
  }
  function filter(change: Partial<Route>) {
    move({ ...route, ...change }, true)
  }
  function goBack() {
    if (back) history.back()
    else move({ page: 'home' })
  }
  function close() {
    copySeq.current++
    show(undefined)
  }
  function popup(o: Overlay) {
    copySeq.current++
    setToast('')
    show(o)
  }
  function viewed(id: string) {
    return {
      recent: [id, ...data.recent.filter((x) => x !== id)],
      viewed: { ...data.viewed, [id]: Date.now() },
    }
  }
  function open(entry: Entry) {
    update(viewed(entry.id))
    move({ page: 'read', id: entry.id })
  }
  function toggleStar(n: Entry) {
    const active = data.stars.includes(n.id)
    update({ stars: active ? data.stars.filter((x) => x !== n.id) : [n.id, ...data.stars] })
    tell(active ? '已取消收藏' : '已收藏，首页常用资产已更新')
  }
  async function copy(text: string, msg = '已复制到剪贴板') {
    const request = ++copySeq.current
    setToast('')
    try {
      await navigator.clipboard.writeText(text)
      if (request === copySeq.current) tell(msg)
    } catch {
      if (request === copySeq.current) setManual(text)
    }
  }
  function save(n: Entry, fromQuick = false) {
    const index = data.entries.findIndex((x) => x.id === n.id)
    const entries = data.entries.slice()
    if (index < 0) entries.unshift(n)
    else entries[index] = n
    update({ entries, ...(fromQuick ? { note: '' } : viewed(n.id)) })
    close()
    if (!fromQuick && route.id !== n.id) move({ page: 'read', id: n.id })
    tell(
      fromQuick
        ? '已存入' + modeNames[mode] + '的收件箱'
        : (index >= 0 ? '已保存到' : '已新建到') + modeNames[mode],
    )
  }
  function capture(organize = false) {
    const body = data.note.trim()
    if (!body) return
    const entry: Entry = {
      id: uniqueId(),
      title: shortTitle(body),
      body,
      summary: body.slice(0, 85),
      kind: '随手记',
      scenes: [],
      tools: [],
      tags: [],
      updated: Date.now(),
    }
    save(entry, true)
    if (organize) popup({ view: 'handoff', entry })
  }
  function changeMode(next: Mode) {
    if (next !== mode) {
      setRecentTab('最近浏览')
      move({ page: 'home' }, false, next)
    } else close()
  }
  function reset() {
    const cleared = mode === 'demo' ? example() : blank()
    setStores((prev) => ({ ...prev, [mode]: cleared }))
    setRecentTab('最近浏览')
    move({ page: 'home' })
    tell(modeNames[mode] + '已重置')
  }
  function focusSearch() {
    if (!search.current || route.page === 'inbox' || route.page === 'starred') move({ page: 'library' })
    else if (route.scene || route.tool || route.tag || route.type)
      move({ page: route.page, query: route.query }, true)
    requestAnimationFrame(() => {
      search.current?.focus()
      search.current?.select()
    })
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (overlay || manual !== undefined || e.isComposing) return
      const typing =
        e.target instanceof HTMLElement && ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)
      if (((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') || (!typing && e.key === '/')) {
        e.preventDefault()
        focusSearch()
      } else if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.key === '?') popup({ view: 'keyboard' })
        if (e.key.toLowerCase() === 'n') popup({ view: 'capture' })
        if (e.key === 'Escape' && route.page === 'read') goBack()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  return {
    manual,
    setManual,
    route,
    mode,
    data,
    map,
    todo,
    organized,
    inbox,
    assets,
    recent,
    starred,
    overlay,
    toast,
    search,
    recentTab,
    setRecentTab,
    storageFailed,
    move,
    filter,
    goBack,
    changeMode,
    reset,
    update,
    open,
    save,
    capture,
    close,
    popup,
    tell,
    toggleStar,
    copy,
    focusSearch,
  }
}
export type UI = ReturnType<typeof useWorkspace>
