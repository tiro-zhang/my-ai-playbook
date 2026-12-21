import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { SnapshotTarget, Source, Reading } from './SnapshotSearch'
import { initial, type Scope } from './Lookup'
import { kinds, type Note, type Personal } from './model'
import type { PreparedHit } from './PersonalSkill'
import type { Member } from './TaskLibrary'
import type { Position } from './DocumentSearch'
import { destination, slug } from '../shared/markdown.mjs'

export type Place = {
  path: string
  anchor?: string
  top: number
  file?: string
  packageVersion?: string
  revision?: string
  documentVersion?: string
  position?: Pick<Position, 'offset' | 'length'>
  resume?: boolean
}
type Trail = {
  past: Place[]
  current?: Place
  future: Place[]
  selected?: string
  trigger?: string
}
export type PluginPlace = {
  view?: 'plugins' | 'skills'
  unfolded?: string[]
  other?: { unfolded?: string[]; top?: number }
  trigger?: string
  fromSearch?: string
  field?: string
  position?: Place['position']
  stamp?: string
  library?: string
  id?: string
  query: string
  category: string
  selected?: string
  fromList?: boolean
  file?: string
  raw?: boolean
  top?: number
  fileTop?: number
}
const pluginList = (library?: string): PluginPlace => ({ library, query: '', category: '' })
type View = {
  collection?: SnapshotTarget
  scope: Scope
  trail: Trail
  full: boolean
  plugin?: PluginPlace
}
type Snapshot = View & { top: number; scroll: number; grid: boolean }
type Location = View & {
  owner?: string
  prior?: Snapshot
  searchDepth?: number
  taskOrigin?: string
  taskVisit?: string
}
const blank: Trail = { past: [], future: [] }
const routes = [
  'home',
  'changelog',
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
  trail.current && {
    ...trail.current,
    anchor: undefined,
    resume: true,
    top: paper()?.scrollTop || 0,
  }

type ResultTarget = {
  source?: Source
  path?: string
  top?: number
  hit?: string
  waiting?: { scope: Scope; library?: string }
}

// A focus refresh can temporarily remove the matching document. Finish the pending
// return after merging its new page, unless the user has already taken another action.
export function useResultFocus(
  ref: RefObject<ResultTarget | undefined>,
  pending: boolean,
  scope: Scope,
  library?: string,
) {
  useLayoutEffect(() => {
    const intent = ref.current
    if (!intent) return
    const { path, top, hit, waiting } = intent
    const clear = () => {
      ref.current = undefined
    }
    if (
      paper() ||
      document.querySelector('dialog[open]') ||
      (waiting && (scope !== waiting.scope || library !== waiting.library))
    )
      return clear()
    const trigger =
      hit &&
      Array.from(document.querySelectorAll<HTMLButtonElement>('button[data-hit]')).find(
        (el) => el.dataset.hit === hit && el.getClientRects().length > 0,
      )
    if (hit && !trigger && pending) {
      if (!waiting) {
        intent.waiting = { scope, library }
        if (top !== undefined) window.scrollTo(0, top)
        document.getElementById('content')?.focus({ preventScroll: true })
      }
      const events = ['keydown', 'pointerdown', 'touchstart', 'wheel', 'focusin']
      for (const type of events) window.addEventListener(type, clear, true)
      return () => {
        for (const type of events) window.removeEventListener(type, clear, true)
      }
    }
    clear()
    if (top !== undefined) window.scrollTo(0, top)
    const entry =
      trigger ||
      Array.from(document.querySelectorAll<HTMLButtonElement>('button[data-path]')).find(
        (el) => el.dataset.path === path && el.getClientRects().length > 0,
      )
    const group = intent.source && document.getElementById('group-' + intent.source)
    const target =
      entry || group || document.querySelector<HTMLElement>('.catalog-heading h1, #content')
    target?.focus({ preventScroll: true })
    entry?.scrollIntoView({ block: 'nearest' })
  })
}

function address(view: View) {
  if (view.plugin?.id !== undefined) return '#plugins/' + view.plugin.id
  const path = view.trail.current?.path
  return path ? '#read/' + encodeURIComponent(path) : '#' + view.scope.page
}
function start(): Location {
  const previous = window.history.state?.playbook as Location | undefined
  if (previous && address(previous) === location.hash) return previous
  const [page, path] = location.hash.slice(1).split('/')
  if (page === 'plugins') {
    const id =
      location.hash === '#plugins'
        ? undefined
        : (location.hash.match(/^#plugins\/([a-f0-9]{64})$/)?.[1] ?? 'invalid')
    return { scope: initial(page), plugin: { ...pluginList(), id }, trail: blank, full: false }
  }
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
  library: string | undefined,
  remember: (path: string) => void,
  notify: (text: string) => void,
) {
  const [savedView, setView] = useState<Location>(start)
  const taskReturn = useRef<{ token: string; resume: () => void }>(undefined)
  const ready = !!library
  const owner = useRef(library)
  const switched =
    ready && !!(savedView.owner || owner.current) && (savedView.owner || owner.current) !== library
  const view: Location = switched
    ? {
        scope: initial(savedView.scope.page),
        trail: blank,
        full: false,
        plugin: savedView.plugin ? pluginList(library) : undefined,
      }
    : savedView
  const [grid, setGrid] = useState(() => {
    try {
      return localStorage.view === 'grid'
    } catch {
      return false
    }
  })
  const search = useRef<HTMLInputElement>(null)
  const [searchRequest, setSearchRequest] = useState(0)
  const { scope, trail, full, prior } = view
  const { page } = scope
  // Discard history from a different library before resolving any snapshot.
  const plugin =
    view.plugin &&
    (view.plugin.library && view.plugin.library !== library
      ? pluginList(library)
      : { ...view.plugin, library })
  const collection = view.collection?.library === library ? view.collection : undefined
  // Pass an already verified file through a single render. History and reload
  // restore only the target and therefore have to verify the file again.
  const handoff = useRef<Reading | undefined>(undefined)
  const reading = handoff.current
  useLayoutEffect(() => {
    handoff.current = undefined
  }, [view])
  const current = trail.current
  const active = current && byPath.get(current.path)
  const restore = useRef<Snapshot | undefined>(undefined)
  const origin = useRef(0)
  // The verified body is handed to the reader in memory, never to pushState.
  const preload = useRef<{ place: Place; data: PreparedHit } | undefined>(undefined)
  const prepared =
    preload.current && preload.current.place === current ? preload.current.data : undefined
  useLayoutEffect(() => {
    preload.current = undefined
  }, [current])

  function snapshot(): Snapshot {
    return {
      scope,
      collection,
      plugin: plugin && {
        ...plugin,
        top: window.scrollY,
        fileTop: document.querySelector('.plugin-page .source-text > [tabindex]')?.scrollTop,
      },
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
    window.history[method]({ playbook: { ...state, owner: library } }, '', address(state))
  }
  function navigate(next: Location, push = true) {
    const there = next.trail.current
    if (
      push &&
      (address(view) !== address(next) ||
        view.collection !== next.collection ||
        there?.file !== current?.file ||
        there?.anchor !== current?.anchor ||
        there?.position?.offset !== current?.position?.offset)
    ) {
      const leaving = snapshot()
      if (leaving.plugin && next.plugin?.fromList) {
        leaving.plugin.selected = next.plugin.id
        leaving.plugin.trigger = next.plugin.trigger
      }
      writeHistory({ ...leaving, prior, searchDepth: view.searchDepth, taskVisit: view.taskVisit })
      if (next.prior?.plugin) next.searchDepth = (view.searchDepth || 0) + 1
      writeHistory(next, true)
    }
    setView(next)
  }
  function go(dest: string, state = '', filters?: Scope['filters']) {
    const next = initial(dest, state)
    if (filters) next.filters = filters
    navigate({
      scope: next,
      trail: blank,
      full: false,
      plugin: dest === 'plugins' ? pluginList(library) : undefined,
    })
    window.scrollTo(0, 0)
    listing()?.scrollTo(0, 0)
  }
  function update(next: Scope) {
    if (plugin) {
      navigate({ scope: { ...next, page: 'all' }, trail: blank, full: false })
      window.scrollTo(0, 0)
      return
    }
    if (next.query !== scope.query)
      next = { ...next, unfolded: undefined, source: next.query.trim() ? next.source : undefined }
    setView({ ...view, scope: next })
    listing()?.scrollTo(0, 0)
  }
  // Keep the task and its temporary choices out of history, even for a self-link.
  function openCompanion(target: Member, resume: () => void) {
    const token = crypto.randomUUID()
    taskReturn.current = { token, resume }
    writeHistory({ ...snapshot(), prior, searchDepth: view.searchDepth, taskOrigin: token })
    const next: Location =
      'plugin' in target
        ? {
            scope: initial('plugins'),
            trail: blank,
            full: false,
            plugin: { ...pluginList(library), id: target.plugin },
          }
        : {
            scope: initial('all'),
            trail: { ...blank, current: { path: target.path, top: 0 } },
            full: false,
          }
    next.taskVisit = token
    writeHistory(next, true)
    setView(next)
    window.scrollTo(0, 0)
  }
  const fromTask =
    !!view.taskVisit &&
    view.taskVisit === taskReturn.current?.token &&
    !current?.file &&
    !trail.past.length
  function openSnapshot(target: SnapshotTarget, data: Reading) {
    if (target.library !== library) return
    handoff.current = data
    if (target.source === 'collection') {
      navigate({ ...view, collection: target })
      return
    }
    const { id, file, position, trigger, stamp, field } = target
    navigate({
      scope: initial('plugins'),
      trail: blank,
      full: false,
      plugin: {
        ...pluginList(library),
        id,
        file,
        position,
        trigger,
        stamp,
        field,
        fromList: !!plugin,
        fromSearch: plugin ? undefined : page,
      },
    })
    window.scrollTo(0, 0)
  }
  function toggleHit(key: string) {
    const unfolded = scope.unfolded || []
    setView({
      ...view,
      scope: {
        ...scope,
        unfolded: unfolded.includes(key) ? unfolded.filter((x) => x !== key) : [...unfolded, key],
      },
    })
  }
  function updatePlugin(next: PluginPlace) {
    setView({ ...view, plugin: next })
  }
  function backToPlugins() {
    if (fromTask || plugin?.fromList || plugin?.fromSearch) return window.history.back()
    navigate(
      { scope: initial('plugins'), trail: blank, full: false, plugin: pluginList(library) },
      false,
    )
    window.scrollTo(0, 0)
  }
  function chooseGrid(next: boolean) {
    setGrid(next)
    try {
      localStorage.view = next ? 'grid' : 'list'
    } catch {
      notify('浏览器暂时无法保存视图偏好')
    }
  }
  const returnToManager = useRef<Snapshot | undefined>(undefined)
  useLayoutEffect(() => {
    const previous = returnToManager.current
    if (!previous) return
    returnToManager.current = undefined
    window.scrollTo(0, previous.top)
    listing()?.scrollTo(0, previous.scroll)
    if (paper()) return
    const visible = (el: HTMLElement) => el.getClientRects().length > 0
    const target =
      Array.from(document.querySelectorAll<HTMLElement>('.scene-manage')).find(visible) ||
      document.querySelector<HTMLElement>('.toggle-index')
    target?.focus({ preventScroll: true })
  }, [view])
  function beginAssociation() {
    const previous = snapshot()
    if (current) navigate({ ...view, trail: blank, full: false }, false)
    return () => {
      returnToManager.current = previous
      chooseGrid(previous.grid)
      const { scope, trail, full } = previous
      navigate({ scope, trail, full, prior }, false)
    }
  }
  function beginSearch(keep = false) {
    if (page !== 'search') {
      const next = keep ? { ...scope, page: 'search' } : initial('search')
      navigate({ scope: next, trail: blank, full: false, prior: snapshot() })
      window.scrollTo(0, 0)
    } else if (current) setView({ ...view, trail: blank, full: false })
    setSearchRequest((request) => request + 1)
  }
  // Focus on commit. Waiting for a frame can undo the next Tab or click.
  useLayoutEffect(() => {
    if (!searchRequest) return
    search.current?.focus()
    search.current?.select()
  }, [searchRequest])
  function exit() {
    if (!prior) return go('home')
    if (prior.plugin && view.searchDepth) return window.history.go(-view.searchDepth)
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
      trigger: linked ? trail.trigger : undefined,
    }
    navigate(
      plugin || page === 'changelog'
        ? { scope: initial('all'), trail: next, full: false }
        : { ...view, trail: next },
    )
    if (!current) window.scrollTo(0, 0)
  }
  function openEntry(n: Note, position?: Position, key?: string) {
    if (!position) return open(n)
    const here = pos(trail)
    if (!current) origin.current = window.scrollY
    navigate({
      ...view,
      trail: {
        past: here ? [...trail.past, here] : [],
        current: {
          path: n.path,
          revision: n.revision,
          position: { offset: position.offset, length: position.length },
          top: 0,
        },
        future: [],
        selected: n.path,
        trigger: key,
      },
    })
    remember(n.path)
    if (!current) window.scrollTo(0, 0)
  }
  function openHit(n: Note, data: PreparedHit, { offset, length }: Position, trigger: string) {
    if (data.tree.path !== n.path || data.tree.revision !== n.revision) return
    const { path, revision, packageVersion } = data.tree
    const place: Place = {
      path,
      revision,
      packageVersion,
      file: data.file.file,
      documentVersion: data.documentVersion,
      position: { offset, length },
      top: 0,
    }
    preload.current = { place, data }
    if (!current) origin.current = window.scrollY
    const here = pos(trail)
    navigate({
      ...view,
      trail: {
        past: here ? [...trail.past, here] : [],
        current: place,
        future: [],
        selected: n.path,
        trigger,
      },
    })
    remember(path)
    if (!current) window.scrollTo(0, 0)
  }
  function openFile(personal: Personal, file: string | undefined, anchor?: string) {
    const here = pos(trail)
    if (!here || here.path !== personal.path) return
    const next: Place = { ...personal, file, anchor, top: 0 }
    navigate({
      ...view,
      trail: { ...trail, past: [...trail.past, here], current: next, future: [] },
    })
  }
  function follow(href: string) {
    const from = current?.file ? current.path.slice(0, -8) + current.file : current?.path
    const path = from && destination(from, href)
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
  const returning = useRef<ResultTarget | undefined>(undefined)
  function closeReader() {
    if (fromTask) return window.history.back()
    navigate({ ...view, trail: blank, full: false }, false)
    returning.current = { path: trail.selected, top: origin.current, hit: trail.trigger }
  }
  function expand() {
    setView({ ...view, full: !full })
  }
  useLayoutEffect(() => {
    const pop = () => {
      const next = start()
      const saved = window.history.state?.playbook
      if (next.owner && next.owner !== library) {
        setView(next)
        return
      }
      if (typeof saved?.scroll === 'number') {
        restore.current = saved
        setGrid(saved.grid)
      }
      if (trail.current && !next.trail.current && next.scope.page === page)
        returning.current = { path: trail.selected, top: saved?.top, hit: trail.trigger }
      if (
        !next.plugin &&
        !next.collection &&
        (next.scope.page === 'search' || next.scope.page === 'home')
      ) {
        if (plugin?.fromSearch && plugin.library === library)
          returning.current = { hit: plugin.trigger, top: saved?.top, source: 'plugins' }
        if (collection)
          returning.current = { hit: collection.trigger, top: saved?.top, source: 'collection' }
      }
      if (next.taskOrigin && next.taskOrigin === taskReturn.current?.token) {
        const { resume } = taskReturn.current
        taskReturn.current = undefined
        resume()
      }
      setView(next)
    }
    window.addEventListener('popstate', pop)
    return () => window.removeEventListener('popstate', pop)
  }, [page, trail, view.plugin, collection, library])
  useLayoutEffect(() => {
    if (!ready) return
    owner.current = library
    if (switched) {
      taskReturn.current = undefined
      returning.current = undefined
      restore.current = undefined
      origin.current = 0
      setView(view)
      return
    }
    if (view.collection && !collection) {
      setView({ ...view, collection: undefined })
      return
    }
    if (view.plugin && view.plugin.library !== library) {
      setView({ ...view, plugin })
      return
    }
    writeHistory(view)
  }, [savedView, library])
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
    // Focus once when entering a location. A late file may arrive after the
    // user moved to the list or another control outside the reader.
    const focused = document.activeElement
    if (!current.file || previous || focused === document.body || focused?.closest('.reading'))
      el.focus({ preventScroll: true })
    if (!current.file && (!current.position || current.resume))
      restorePaper(current, active?.info.headings || [])
  }, [current, page, ready])
  return {
    scope,
    openCompanion,
    fromTask,
    plugin,
    openSnapshot,
    reading,
    collection,
    toggleHit,
    updatePlugin,
    backToPlugins,
    trail,
    full,
    current,
    returning,
    active,
    search,
    grid,
    chooseGrid,
    go,
    update,
    beginSearch,
    beginAssociation,
    exit,
    open,
    openFile,
    prepared,
    openHit,
    openEntry,
    follow,
    travel,
    closeReader,
    expand,
  }
}

export function restorePaper(current: Place, headings: Note['info']['headings']) {
  const el = paper()
  if (!el) return
  const index = headings.findIndex((h) => h.anchor === current.anchor)
  el.scrollTop = current.top
  if (index === 0 && headings[index].level === 1 && !current.file) el.scrollTop = 0
  else if (index >= 0)
    el.querySelectorAll('.markdown > :is(h1,h2,h3,h4,h5,h6)')[index]?.scrollIntoView({
      block: 'start',
    })
}
