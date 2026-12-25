import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  api,
  types,
  kinds,
  kind,
  promptText,
  type Data,
  type Note,
  type Kind,
  type DraftSummary,
  type Management,
} from './model'
import { Dashboard, Templates, type Actions } from './Dashboard'
import { AssetIndex, Results, SidebarToggle, hasFilters } from './Discovery'
import { initial, matchNotes, candidates } from './Lookup'
import { useDocumentSearch } from './DocumentSearch'
import { useSelection } from './Selection'
import { Reader, Handoff, Dialog } from './Reader'
import { Editor, type Edit } from './Editor'
import { type Stored } from './useDraft'
import { useNavigation, useResultFocus } from './Navigation'
import { Header, Hero } from './Header'
import { Changelog } from './Changelog'
import { useCapture } from './Capture'
import { useProgress, snippet } from './Reuse'
import { Stats } from './Stats'
import { SkillTools } from './SkillTools'
import './skill-tools.css'
import { Plugins, ScanPlugins } from './Plugins'
import { SkillCollection, CollectionHit } from './SkillCollection'
import { useSnapshotSearch } from './SnapshotSearch'
import { Classification } from './Classification'
import { SkillSync } from './SkillSync'
import { TrashDialog } from './TrashDialog'
import { isMaterial } from '../shared/materials.mjs'
import { MaterialImport } from './MaterialImport'
import { Composer } from './Composer'
import { Fill } from '../ui/Fill'
import '../ui/screen.css'
import './style.css'
import './workbench.css'
import './management.css'
import './materials.css'
import './playbook.css'
import './document-search.css'
import './changelog.css'
import { SceneManager, SceneProvider } from './Scenes'
import { TaskProvider, type TaskView } from './TaskLibrary'
import { Combinations } from './Combinations'
import './tasks.css'
import { CarePanels } from './CarePanels'
import { AdvancedManagement } from './AdvancedManagement'
import './care.css'
const pages: Record<string, string> = {
  home: '工作台',
  history: '最近浏览',
  all: '资产库',
  recent: '最近更新',
  favorites: '我的收藏',
  templates: '模板中心',
  search: '搜索结果',
  ...Object.fromEntries(Object.keys(types).map((k) => [k, types[k as Kind].name])),
}
type Modal =
  | Management
  | { mode: 'tasks'; view: TaskView; libraryId: string }
  | ({ mode: 'edit' } & Edit)
  | { mode: 'request' | 'fill'; note: Note }
  | { mode: 'choose'; original?: Note }
  | { mode: 'settings' | 'stats' | 'index' | 'templateCenter' }
type Visit = { path: string; time: number; generation?: number }
const visits = (id: string): Visit[] => {
  try {
    const items = JSON.parse(localStorage.getItem('visits-' + id) || '[]')
    return Array.isArray(items)
      ? items.filter((x) => typeof x?.path === 'string' && Number.isFinite(x.time))
      : []
  } catch {
    return []
  }
}
function App() {
  const [data, setData] = useState<Data>()
  const [drafts, setDrafts] = useState<DraftSummary[]>([])
  const [error, setError] = useState('')
  const [storedHistory, setHistory] = useState<Visit[]>([])
  const [modal, setModal] = useState<Modal>()
  const [manual, setManual] = useState<string>()
  const [message, setMessage] = useState('')
  const [recentTab, setRecentTab] = useState('最近浏览')
  const [width, setWidth] = useState(320)
  const [sidebar, setSidebar] = useState(true)
  const [pluginRefresh, setPluginRefresh] = useState(0)
  const [wide, setWide] = useState(() => window.innerWidth >= 1021)
  useEffect(() => {
    function resize() {
      setWide(window.innerWidth >= 1021)
    }
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])
  const timer = useRef(0)
  const request = useRef(0)
  const activeLibrary = useRef<string>(undefined)
  const notes = data?.notes || []
  const favs = data?.favorites || []
  const byPath = new Map(notes.map((n) => [n.path, n]))
  const history = storedHistory.filter(
    (item) =>
      byPath.has(item.path) && (item.generation ?? 0) === (byPath.get(item.path)?.generation ?? 0),
  )
  const organized = new Set(notes.flatMap((n) => n.info.sources).filter((p) => byPath.has(p)))
  const pending = notes.filter((n) => kind(n) === 'inbox' && !organized.has(n.path))
  const nav = useNavigation(byPath, data?.libraryId, remember, notify)
  const { scope, trail, current, active, grid, open, follow, full, expand, closeReader, travel } =
    nav
  const { page } = scope
  const selection = useSelection(
    data?.libraryId || '',
    kinds.some((k) => k === page) ? 'all' : nav.plugin?.fromSearch || page,
  )
  useEffect(() => {
    if (modal?.mode === 'classification' && !selection.active) setModal(undefined)
  }, [modal, selection.active])
  useEffect(() => {
    if (modal?.mode !== 'scanPlugins') return
    const leaveScan = () => setModal(undefined)
    window.addEventListener('popstate', leaveScan)
    return () => window.removeEventListener('popstate', leaveScan)
  }, [modal])
  const progress = useProgress(data?.libraryId || '', notify)
  const capture = useCapture({
    load,
    edit: (stored) => setModal({ mode: 'edit', category: 'inbox', stored }),
    handoff: (note) => setModal({ mode: 'request', note }),
    notify,
  })
  const paths = history.map((h) => h.path)
  const recent = paths.flatMap((p) => byPath.get(p) || [])
  function notify(text: string) {
    setMessage(text)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setMessage(''), 3400)
  }
  async function load() {
    const id = ++request.current
    try {
      const [d, ds] = await Promise.all([api<Data>('library'), api<DraftSummary[]>('drafts')])
      if (request.current !== id) return
      if (activeLibrary.current && activeLibrary.current !== d.libraryId) {
        setModal((previous) =>
          previous && ['tasks', 'scenes', 'compose'].includes(previous.mode) ? undefined : previous,
        )
      }
      activeLibrary.current = d.libraryId
      setData(d)
      setDrafts(ds)
      setError('')
      setHistory(visits(d.libraryId))
      return d
    } catch {
      if (id === request.current) setError('无法读取资料库，当前内容可能已过期。')
    }
  }
  useEffect(() => {
    void load()
    const refresh = () => void load()
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [])
  function remember(path?: string) {
    if (!data) return
    const key = 'visits-' + data.libraryId
    const items = path
      ? [
          { path, time: Date.now(), generation: byPath.get(path)?.generation },
          ...visits(data.libraryId).filter((i) => i.path !== path),
        ]
      : []
    setHistory(items)
    try {
      localStorage.setItem(key, JSON.stringify(items))
    } catch {
      notify('本机无法存储浏览记录')
    }
  }
  function go(dest: string, state = '') {
    selection.discard()
    setModal(undefined)
    nav.go(dest, state)
  }
  function settings() {
    setModal({ mode: 'settings' })
  }
  function choose(original?: Note) {
    setModal({ mode: 'choose', original })
  }
  function refresh() {
    setPluginRefresh((n) => n + 1)
    void load().then((d) => {
      if (d) notify('已刷新资料库')
    })
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        modal ||
        manual !== undefined ||
        document.querySelector('dialog[open]') ||
        e.isComposing ||
        e.defaultPrevented
      )
        return
      const typing =
        e.target instanceof HTMLElement &&
        ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)
      if (((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') || (!typing && e.key === '/')) {
        e.preventDefault()
        if (data) nav.beginSearch()
      } else if (e.key === 'Escape') {
        if (current?.file && trail.past.length) travel('past')
        else if (full) expand()
        else if (current) closeReader()
        else if (selection.active) {
          const details = document.querySelector<HTMLDetailsElement>('.batch-strip details[open]')
          if (details) {
            details.open = false
            details.querySelector('summary')?.focus()
          } else selection.leave()
        } else if (page === 'search') nav.exit()
        else if (page === 'home' && hasFilters(scope)) nav.update(initial('home'))
      } else if (!typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (e.key === '?') settings()
        if (e.key.toLowerCase() === 'n' && data) capture.expand()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  function create(category: Kind, original?: Note, guided = false) {
    setModal({ mode: 'edit', category, original, guided })
  }
  function close() {
    setModal(undefined)
    void load()
  }
  function closeTasks(view: TaskView) {
    if (view.manager) setModal({ mode: 'scenes' })
    else close()
    // Visiting a companion remounts the origin, so Dialog's old trigger can be detached.
    requestAnimationFrame(() => {
      const origin = view.manager
        ? Array.from(document.querySelectorAll<HTMLButtonElement>('[data-task-scene]')).find(
            (el) => el.dataset.taskScene === view.scene,
          )
        : view.id
          ? Array.from(document.querySelectorAll<HTMLButtonElement>('[data-task-id]')).find(
              (el) => el.dataset.taskId === view.id,
            )
          : document.querySelector<HTMLElement>('.task-scene button')
      const fallback = document.querySelector<HTMLElement>(
        'dialog[open] [data-first], .paper, .results-head',
      )
      ;(origin || fallback)?.focus({ preventScroll: true })
      origin?.scrollIntoView({ block: 'nearest' })
    })
  }
  async function star(n: Note) {
    const enabled = !favs.includes(n.path)
    try {
      const favorites = await api<string[]>('favorite', {
        path: n.path,
        active: enabled,
        revision: n.revision,
      })
      setData((d) => d && { ...d, favorites })
      notify(enabled ? '已加入收藏' : '已取消收藏')
    } catch (e) {
      notify((e as Error).message)
    }
  }
  const copyRequest = useRef(0)
  async function copy(value: string, success = '已复制到剪贴板') {
    const id = ++copyRequest.current
    setMessage('')
    try {
      await navigator.clipboard.writeText(value)
      if (id === copyRequest.current) notify(success)
    } catch {
      if (id === copyRequest.current) setManual(value)
    }
  }
  async function restore(id: string) {
    try {
      const stored = await api<Stored>('drafts/' + id)
      setModal({ mode: 'edit', category: stored.fields.category, stored })
      void load()
    } catch {
      notify('草稿不可用，请刷新资料库')
    }
  }
  const actions: Actions = {
    manage: setModal,
    open: (n: Note) => open(n),
    star,
    copy: (n: Note) =>
      isMaterial(kind(n)) ? setModal({ mode: 'compose', note: n }) : copy(promptText(n)),
    favorites: favs,
    visits: new Map(history.map((item) => [item.path, item.time])),
    progress,
    fill: (note) => setModal({ mode: 'fill', note }),
    organize: choose,
    filter: (field, value) => nav.go('all', '', { [field]: [value] }),
    organized,
    selected: trail.selected,
  }
  const onHome = page === 'home' && !current
  // Older bookmarks and the statistics chart still address a type as a page.
  // Show that constraint in the same editable filter as the sidebar selection.
  const directType = kinds.find((k) => k === page)
  const scoped =
    page === 'templates'
      ? initial('all')
      : directType
        ? {
            ...scope,
            page: 'all',
            filters: { ...scope.filters, category: [types[directType].name] },
          }
        : scope
  const libraryPage = scoped.page === 'all' || !!nav.plugin
  const showIndex = libraryPage && sidebar && wide && !full
  const indexControls = {
    sidebar: showIndex || modal?.mode === 'index',
    toggleSidebar: () => (wide ? setSidebar(!sidebar) : setModal({ mode: 'index' })),
  }
  const plugins = () => go('plugins')
  const unified = (page === 'home' || page === 'search') && !!scope.query.trim()
  const source = unified ? scope.source || 'all' : 'personal'
  const personal = source === 'personal' || source === 'all'
  const shared = {
    query: unified ? scope.query : '',
    library: data?.libraryId,
    revision: pluginRefresh,
    toggle: nav.toggleHit,
    unfold: scope.unfolded || [],
    visit: nav.openSnapshot,
  }
  const pluginResults = useSnapshotSearch({
    ...shared,
    source: 'plugins',
    visible: source === 'all' || source === 'plugins',
  })
  const collectionResults = useSnapshotSearch({
    ...shared,
    source: 'collection',
    visible: source === 'all' || source === 'collection',
  })
  const pool =
    !personal || page === 'changelog' || (onHome && !hasFilters(scope) && !selection.active)
      ? []
      : candidates(notes, scoped, actions, paths).filter(
          (n) => !selection.scene || kind(n) !== 'inbox',
        )
  const search = useDocumentSearch(
    data,
    pool,
    scoped,
    paths,
    current,
    !!modal,
    nav.openHit,
    load,
    nav.openEntry,
    nav.toggleHit,
  )
  useResultFocus(
    nav.returning,
    nav.returning.current?.source === 'plugins'
      ? pluginResults.restoring
      : nav.returning.current?.source === 'collection'
        ? collectionResults.restoring
        : search.pending,
    scope,
    data?.libraryId,
  )
  const { results } = search
  async function saved(path: string, warning?: string) {
    setModal(undefined)
    const d = await load()
    const n = d?.notes.find((x) => x.path === path)
    if (n) {
      if (current?.path !== path) open(n, undefined, !!current, false)
      const outside =
        page !== 'home' &&
        page !== 'changelog' &&
        page !== 'templates' &&
        !matchNotes(d!.notes, scope, actions, paths).includes(n)
      notify(warning || (outside ? '已保存，此条目已移出当前结果' : '已保存到 ' + path))
    } else notify(warning || '已保存，请刷新查看')
  }
  function resize(value: number) {
    setWidth(Math.max(255, Math.min(value, Math.min(540, window.innerWidth - 435))))
  }

  const resultsView = (
    <Results
      scope={scoped}
      external={unified ? { plugins: pluginResults, collection: collectionResults } : undefined}
      selection={selection}
      update={nav.update}
      notes={notes}
      results={results}
      actions={{ ...actions, search, open: unified ? (n) => void search.entry(n) : actions.open }}
      heading={
        page === 'home'
          ? hasFilters(scope)
            ? '搜索结果'
            : '最近更新'
          : page === 'templates'
            ? '资产库'
            : pages[page]
      }
      grid={grid}
      view={nav.chooseGrid}
      clear={() => remember()}
      input={nav.search}
      exit={nav.exit}
      templates={() => setModal({ mode: 'templateCenter' })}
      quick={capture.expand}
      embedded={onHome}
      reading={!!current}
      {...indexControls}
    />
  )
  const workspace = (
    <>
      <a
        href="#content"
        className="skip"
        onClick={(e) => {
          e.preventDefault()
          document.getElementById('content')?.focus()
        }}
      >
        跳至内容
      </a>
      <Header
        page={page}
        reading={!!current}
        count={pending.length}
        status={error ? '未连接' : data ? '本地库' : '连接中'}
        enabled={!!data}
        go={go}
        settings={settings}
        quick={capture.expand}
        add={() => choose()}
        refresh={refresh}
        find={() => nav.beginSearch()}
        advanced={() => setModal({ mode: 'advanced' })}
      />
      {error && (
        <div className="warning" role="alert">
          {error}
          <button className="link" onClick={load}>
            重试
          </button>
        </div>
      )}
      {!!data?.unavailable?.length && (
        <div className="warning" role="alert">
          部分目录或文件未能读取，请在健康检查中核对。
        </div>
      )}
      <main id="content" tabIndex={-1}>
        {page === 'changelog' && !current ? (
          <Changelog />
        ) : !data ? (
          !error && <div className="frame calm">正在读取资料库…</div>
        ) : onHome ? (
          <>
            <Hero
              scope={scope}
              update={nav.update}
              input={nav.search}
              submit={
                selection.active
                  ? undefined
                  : () => (hasFilters(scope) ? nav.beginSearch(true) : go('all'))
              }
            />
            <Dashboard
              {...{
                notes,
                actions,
                go,
                create,
                recent,
                pending,
                restore,
                capture,
                recentTab,
                setRecentTab,
              }}
              drafts={drafts.filter((d) => d.id !== capture.draft.ref?.id)}
            >
              {hasFilters(scope) || selection.active ? resultsView : null}
            </Dashboard>
          </>
        ) : page === 'templates' && !current ? (
          <div className="frame secondary-layout">
            <div className="catalog-heading">
              <h1>模板中心</h1>
            </div>
            <p className="help">选择类型，核对 Markdown 预览和存放目录后保存。</p>
            <Templates create={create} />
          </div>
        ) : (
          <div
            className={
              current
                ? 'desk split ' + (full ? 'full' : '')
                : libraryPage
                  ? 'library-layout secondary-layout'
                  : 'frame secondary-layout'
            }
          >
            {showIndex && <AssetIndex notes={notes} scope={scoped} update={nav.update} />}
            <section
              key={libraryPage ? 'all' : page}
              className="listing"
              style={current ? { width } : undefined}
            >
              {nav.plugin ? (
                <Plugins
                  key={data.libraryId + ':' + (nav.plugin.id ?? '')}
                  place={nav.plugin}
                  update={nav.updatePlugin}
                  open={nav.openSnapshot}
                  initial={nav.reading?.plugin}
                  back={nav.backToPlugins}
                  fromTask={nav.fromTask}
                  sidebar={<SidebarToggle {...indexControls} />}
                  refresh={load}
                  revision={pluginRefresh}
                />
              ) : (
                resultsView
              )}
            </section>
            {current && (
              <>
                <div
                  role="separator"
                  aria-label="调整列表宽度"
                  aria-orientation="vertical"
                  aria-valuenow={width}
                  tabIndex={0}
                  className="divider"
                  title="拖动或用方向键调整，双击或按 Home 复位"
                  onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
                  onPointerMove={(e) => {
                    if (e.currentTarget.hasPointerCapture(e.pointerId))
                      resize(
                        e.clientX -
                          e.currentTarget.previousElementSibling!.getBoundingClientRect().left,
                      )
                  }}
                  onDoubleClick={() => setWidth(320)}
                  onKeyDown={(e) => {
                    if (e.key === 'Home') setWidth(320)
                    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
                      resize(width + (e.key === 'ArrowLeft' ? -20 : 20))
                  }}
                />
                <Reader
                  key={
                    current.path +
                    (current.documentVersion || '') +
                    String(current.position?.offset ?? '')
                  }
                  prepared={nav.prepared}
                  retrySearch={
                    current.documentVersion || current.position
                      ? () => {
                          closeReader()
                          void search.retry()
                        }
                      : undefined
                  }
                  place={current}
                  openFile={nav.openFile}
                  notify={notify}
                  refresh={refresh}
                  note={active}
                  {...{ notes, actions, follow, copy, full }}
                  expand={expand}
                  close={closeReader}
                  fromTask={nav.fromTask}
                  edit={() =>
                    active && setModal({ mode: 'edit', category: kind(active), note: active })
                  }
                  organize={(k) => create(k, active, isMaterial(k))}
                  codex={() => active && setModal({ mode: 'request', note: active })}
                  outside={
                    (page !== 'home' || hasFilters(scope)) && !!active && !results.includes(active)
                  }
                  back={
                    trail.past.length
                      ? () => travel('past')
                      : current.documentVersion
                        ? closeReader
                        : undefined
                  }
                  forward={trail.future.length ? () => travel('future') : undefined}
                />
              </>
            )}
          </div>
        )}
      </main>
      {!current && (
        <footer className="frame site-foot">
          <span>
            本地 Markdown 知识库 ·{' '}
            {data
              ? notes.length - notes.filter((n) => kind(n) === 'inbox').length + ' 篇资产'
              : '未连接'}
          </span>
          <div className="flex">
            <button onClick={() => go('history')}>浏览历史</button>
            <button onClick={() => go('templates')}>模板中心</button>
            <button onClick={() => setModal({ mode: 'stats' })}>资产统计</button>
            <button onClick={settings}>偏好设置</button>
          </div>
        </footer>
      )}
      {modal?.mode === 'advanced' && (
        <AdvancedManagement
          close={close}
          dismiss={() => setModal(undefined)}
          manage={setModal}
          plugins={plugins}
          batch={() => {
            setModal(undefined)
            if (page !== 'all') go('all')
            selection.begin()
          }}
          templates={() => setModal({ mode: 'templateCenter' })}
          stats={() => setModal({ mode: 'stats' })}
        />
      )}
      {modal?.mode === 'index' && (
        <Dialog close={close}>
          <AssetIndex
            notes={notes}
            scope={scoped}
            update={(s) => {
              nav.update(s)
              setModal(undefined)
            }}
          />
          <div className="dialog-foot">
            <button className="secondary" onClick={close}>
              返回列表
            </button>
          </div>
        </Dialog>
      )}
      {modal?.mode === 'templateCenter' && (
        <Dialog close={close} wide>
          <h2>模板中心</h2>
          <p className="help">选择类型，核对 Markdown 预览和存放目录后保存。</p>
          <Templates create={create} />
        </Dialog>
      )}
      {modal?.mode === 'scenes' && (
        <SceneManager
          close={close}
          associate={(name) => {
            setModal(undefined)
            selection.begin(name, nav.beginAssociation())
          }}
        />
      )}
      {modal?.mode === 'tasks' && data && modal.libraryId === data.libraryId && (
        <Combinations
          view={modal.view}
          data={data}
          close={() => closeTasks(modal.view)}
          visit={(target, session) => {
            setModal(undefined)
            nav.openCompanion(target, () =>
              setModal({ ...modal, view: { ...modal.view, session } }),
            )
          }}
        />
      )}
      {modal?.mode === 'scanPlugins' && <ScanPlugins close={close} done={plugins} />}
      {nav.collection && (
        <CollectionHit
          initial={nav.reading?.collection}
          target={nav.collection}
          close={() => window.history.back()}
          refresh={load}
        />
      )}
      {modal?.mode === 'collection' && <SkillCollection close={close} refresh={load} />}
      {modal?.mode === 'classification' && selection.active && (
        <Classification
          items={modal.items}
          hidden={modal.hidden}
          scene={modal.scene}
          close={() => setModal(undefined)}
          refresh={load}
          changeItems={selection.replace}
          done={(action, scene) => {
            setModal(undefined)
            if (action === 'view' && scene) {
              selection.discard()
              nav.go('all', '', { scenes: [scene] })
            } else if (action === 'continue' || (libraryPage && !modal.scene)) {
              selection.resume()
            } else selection.leave()
          }}
        />
      )}
      {modal?.mode === 'personal' && (
        <SkillSync
          direction="multi"
          personal={modal.personal}
          close={close}
          refresh={async () => {
            modal.finished()
            return load()
          }}
        />
      )}
      {modal?.mode === 'tools' && <SkillTools close={close} />}
      {(modal?.mode === 'import' || modal?.mode === 'export' || modal?.mode === 'multi') && (
        <SkillSync direction={modal.mode} close={close} refresh={load} />
      )}
      {(modal?.mode === 'scanRules' || modal?.mode === 'markdown') && (
        <MaterialImport
          scanRules={modal.mode === 'scanRules'}
          close={close}
          refresh={load}
          open={saved}
        />
      )}
      {modal?.mode === 'compose' && data && (
        <Composer
          data={data}
          note={modal.note}
          full={modal.full}
          close={close}
          edit={(n) => setModal({ mode: 'edit', category: kind(n), note: n })}
        />
      )}
      {(modal?.mode === 'trash' || modal?.mode === 'delete') && (
        <TrashDialog
          paths={modal.mode === 'delete' ? modal.paths : undefined}
          close={close}
          refresh={async () => {
            const d = await load()
            if (current && d && !d.notes.some((n) => n.path === current.path)) closeReader()
          }}
        />
      )}
      {modal?.mode === 'stats' && (
        <Stats
          notes={notes}
          go={go}
          close={close}
          scene={(name) => {
            setModal(undefined)
            nav.go('all', '', { scenes: [name] })
          }}
        />
      )}
      {modal?.mode === 'fill' && (
        <Dialog close={close} wide>
          <Fill
            title={modal.note.info.title}
            snippet={snippet(modal.note)!}
            close={close}
            copy={copy}
            label={kind(modal.note) === 'prompts' ? '复制提示词' : '复制复用文本'}
          />
        </Dialog>
      )}
      {modal?.mode === 'choose' && (
        <Dialog close={close}>
          <h2>{modal.original ? '整理成资产' : '新建资产'}</h2>
          <p className="help">
            {modal.original
              ? '将「' + modal.original.info.title + '」整理为独立文件，保留原文和来源链接。'
              : '选择类型，填写内容并预览后保存到本地资料库。'}
          </p>
          <Templates create={(category) => create(category, modal.original, true)} />
        </Dialog>
      )}
      {modal?.mode === 'settings' && (
        <Dialog close={close}>
          <h2>本地资料库与偏好设置</h2>
          <p className="help">
            正式工作台直接读写本项目的 Markdown。收藏和草稿保存在
            .playbook/，最近浏览与步骤进度保存在当前浏览器。
          </p>
          <div className="fields">
            <label>
              资产浏览方式
              <select
                aria-label="资产浏览方式"
                value={grid ? 'grid' : 'list'}
                onChange={(e) => nav.chooseGrid(e.target.value === 'grid')}
              >
                <option value="list">列表</option>
                <option value="grid">卡片</option>
              </select>
            </label>
          </div>
          <div className="shortcuts">
            {['搜索全库', '写一条随手记', '保存随手记或资产', '返回或关闭', '查看快捷键'].map(
              (t, i) => (
                <div className="between" key={t}>
                  {t}
                  <kbd>{['⌘ K / Ctrl K', 'N', '⌘ ↵ / Ctrl ↵', 'Esc', '?'][i]}</kbd>
                </div>
              ),
            )}
          </div>
          <p className="help">
            整理请求需要自行粘贴到
            Codex。只有确认同步后才会写入所选工具目录。扫描、编辑和删除均不会卸载本机 Skill。
          </p>
          <div className="dialog-foot">
            <button className="link" onClick={refresh}>
              刷新资料库
            </button>
            <button className="secondary" onClick={() => go('history')}>
              浏览历史
            </button>
            <button className="primary" onClick={close}>
              完成
            </button>
          </div>
        </Dialog>
      )}
      {modal?.mode === 'edit' && data && (
        <Editor {...modal} {...{ data, close, saved, copy, refresh: load, offline: error }} />
      )}
      {modal?.mode === 'request' && (
        <Handoff
          note={modal.note}
          close={close}
          copy={copy}
          organize={(category) => create(category, modal.note, true)}
        />
      )}
      {manual !== undefined && (
        <Dialog close={() => setManual(undefined)}>
          <h2>请手动复制</h2>
          <p>剪贴板不可用，请选择下方内容复制。</p>
          <textarea
            data-first
            className="manual"
            rows={12}
            readOnly
            value={manual}
            onFocus={(e) => e.target.select()}
            aria-label="手动复制"
          />
        </Dialog>
      )}
      {message && !modal && (
        <div className="toast" role="status">
          {message}
        </div>
      )}
      {message && modal && <Notice text={message} />}
    </>
  )
  return (
    <TaskProvider
      key={data?.libraryId}
      data={data}
      byPath={byPath}
      refresh={load}
      scene={
        !scoped.unassigned && scoped.filters.scenes?.length === 1
          ? scoped.filters.scenes[0]
          : undefined
      }
      open={(view) => data && setModal({ mode: 'tasks', view, libraryId: data.libraryId })}
    >
      <SceneProvider
        key={data?.libraryId}
        libraryId={data?.libraryId || ''}
        notes={notes}
        manage={() => setModal({ mode: 'scenes' })}
      >
        <CarePanels data={data} copy={copy} notify={notify} offline={error}>
          {workspace}
        </CarePanels>
      </SceneProvider>
    </TaskProvider>
  )
}

function Notice({ text }: { text: string }) {
  useEffect(() => {
    const el = document.querySelector('dialog')
    if (!el) return
    const msg = document.createElement('div')
    msg.className = 'toast'
    msg.setAttribute('role', 'status')
    msg.textContent = text
    el.append(msg)
    return () => msg.remove()
  }, [text])
  return null
}
createRoot(document.getElementById('root')!).render(<App />)
