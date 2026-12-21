import { type RefObject } from 'react'
import { OrganizeResults, selectionFor, type SelectionState } from './Selection'
import {
  Bookmark,
  Puzzle,
  Activity,
  RefreshCw,
  Settings2,
  FolderInput,
  ScanLine,
  Upload,
  SquareCheckBig,
  ArchiveRestore,
  BarChart3,
  Layers3,
  FileInput,
  FileSearch,
  FileStack,
  LayoutGrid,
  List,
  NotebookPen,
  PanelLeft,
  Search,
  X,
} from 'lucide-react'
import { facets, unique } from '../shared/markdown.mjs'
import { groupOf, isMaterial } from '../shared/materials.mjs'
import { types, kinds, kind, statuses, type Note } from './model'
import { Badge, Entries, type Actions } from './Dashboard'
import { SearchBox } from './Header'
import { SourceTabs, SnapshotGroup, type SnapshotState } from './SnapshotSearch'
import { SearchStatus } from './DocumentSearch'
import { Scenes, chooseScene, useScenes } from './Scenes'
import { useTasks } from './TaskLibrary'
import { useCare } from './Care'
import { sceneLabel } from '../shared/scenes.mjs'
import { ActionMenu, type Choice } from './ActionMenu'
import { type Dimension, type Scope, terms, keys, initial, dimensions } from './Lookup'

export const hasFilters = (scope: Scope) =>
  !!(
    scope.unassigned ||
    scope.query.trim() ||
    Object.values(scope.filters).some((list) => list?.length)
  )

export function AssetIndex({
  notes,
  scope,
  update,
  plugins,
}: {
  notes: Note[]
  scope: Scope
  update: (next: Scope) => void
  plugins: () => void
}) {
  const care = useCare()
  const selectType = (category: string[]) =>
    update({ ...scope, page: 'all', filters: { ...scope.filters, category } })
  const active = scope.filters.category
  return (
    <aside className="asset-index" aria-label="资产分类">
      <h2>资产分类</h2>
      <button aria-pressed={scope.page === 'all' && !active?.length} onClick={() => selectType([])}>
        全部资产<small>{notes.filter((n) => kind(n) !== 'inbox').length}</small>
      </button>
      {kinds.map((k) => {
        const label = types[k].name
        const pressed = active?.includes(label) || false
        return (
          <button key={k} aria-pressed={pressed} onClick={() => selectType([label])}>
            <Badge compact k={k} />
            {label}
            <small>{notes.filter((n) => kind(n) === k).length}</small>
          </button>
        )
      })}
      <h2>扩展管理</h2>
      <div role="group" aria-label="扩展管理">
        <button aria-current={scope.page === 'plugins' ? 'page' : undefined} onClick={plugins}>
          <Puzzle />
          插件库
        </button>
      </div>
      <h2>资产管理</h2>
      <div role="group" aria-label="资产维护">
        <button onClick={() => care({ type: 'status' })}>
          <RefreshCw />
          同步状态
        </button>
        <button onClick={() => care({ type: 'health' })}>
          <Activity />
          健康检查
        </button>
      </div>
      <h2>场景</h2>
      <Scenes side scope={scope} update={update} />
    </aside>
  )
}

export function SidebarToggle({
  sidebar,
  toggleSidebar,
}: {
  sidebar: boolean
  toggleSidebar: () => void
}) {
  return (
    <button
      className="icon toggle-index"
      aria-label="切换侧栏"
      aria-expanded={sidebar}
      title={sidebar ? '收起资产分类' : '展开资产分类'}
      onClick={toggleSidebar}
    >
      <PanelLeft />
      <span className="category-toggle-label">分类</span>
    </button>
  )
}

export function Results({
  scope,
  update,
  notes,
  results,
  actions,
  heading,
  grid,
  view,
  clear,
  input,
  exit,
  stats,
  templates,
  quick,
  embedded,
  reading,
  sidebar,
  toggleSidebar,
  plugins,
  selection,
  external,
}: {
  external?: { plugins: SnapshotState; collection: SnapshotState }
  selection: SelectionState
  scope: Scope
  update: (s: Scope) => void
  notes: Note[]
  results: Note[]
  actions: Actions
  heading: string
  grid: boolean
  view: (g: boolean) => void
  clear: () => void
  input: RefObject<HTMLInputElement | null>
  exit: () => void
  stats: () => void
  templates: () => void
  quick: () => void
  embedded?: boolean
  reading?: boolean
  sidebar: boolean
  toggleSidebar: () => void
  plugins: () => void
}) {
  const { query, filters, page } = scope
  const source = external ? scope.source || 'all' : 'personal'
  const personal = source === 'all' || source === 'personal'
  const showPlugins = source === 'plugins' || source === 'all'
  const showCollection = source === 'collection' || source === 'all'
  const externalEmpty =
    external &&
    (!showPlugins || (!external.plugins.hits.length && !external.plugins.incomplete)) &&
    (!showCollection || (!external.collection.hits.length && !external.collection.incomplete))
  const inbox = page === 'inbox'
  const { scenes } = useScenes()
  const tasks = useTasks()
  const oneScene = !scope.unassigned && filters.scenes?.length === 1 ? filters.scenes[0] : undefined
  const assets = page === 'all'
  const batch = selection.active
  const incomplete = actions.search?.pending || !!actions.search?.issues.length
  const count = results.length + ' 条'
  const resultCount = !incomplete
    ? count
    : results.length
      ? '已找到 ' + count
      : actions.search?.pending
        ? '查找中'
        : '结果不完整'
  const picks = selectionFor(selection, results, notes)
  const skillFilter = filters.category?.length === 1 && filters.category[0] === types.skills.name
  const options: Record<Dimension, string[]> = {
    group: unique(
      notes
        .filter((n) => {
          const k = kind(n)
          return (
            isMaterial(k) && (!filters.category?.length || filters.category.includes(types[k].name))
          )
        })
        .map((n) => groupOf(n.path)),
    ),
    category: (assets ? [...kinds] : [...kinds, 'inbox' as const]).map((k) => types[k].name),
    state: assets ? statuses : [...statuses, '待整理', '已整理'],
    scenes: [],
    tools: [],
    tags: [],
  }
  for (const f of facets) options[f] = unique(notes.flatMap((n) => n.info[f]))
  options.scenes = scenes.filter((s) => s.count).map((s) => s.name)
  const active = hasFilters(scope)
  const imports: Choice[] = [
    { label: '导入 Markdown', Icon: FileInput, run: () => actions.manage({ mode: 'markdown' }) },
    { label: '扫描本机规则', Icon: FileSearch, run: () => actions.manage({ mode: 'scanRules' }) },
    { label: '扫描本机 Skill', Icon: ScanLine, run: () => actions.manage({ mode: 'import' }) },
    { label: '扫描插件', Icon: Puzzle, run: () => actions.manage({ mode: 'scanPlugins' }) },
  ]
  const sync: Choice[] = [
    { label: '同步到工具', Icon: Upload, run: () => actions.manage({ mode: 'multi' }) },
    { label: '同步到 Codex', Icon: Upload, run: () => actions.manage({ mode: 'export' }) },
  ]
  const management: Choice[] = [
    { label: '模板中心', Icon: FileStack, run: templates },
    { label: '查看统计', Icon: BarChart3, run: stats },
    { label: '回收站', Icon: ArchiveRestore, run: () => actions.manage({ mode: 'trash' }) },
    { label: '管理工具', Icon: Settings2, run: () => actions.manage({ mode: 'tools' }) },
    { label: '开源收藏', Icon: Bookmark, run: () => actions.manage({ mode: 'collection' }) },
    { label: '插件库', Icon: Puzzle, run: plugins },
    { label: '批量同步', Icon: Upload, children: sync },
  ]
  function toggle(key: Dimension, x: string) {
    if (key === 'scenes') return update(chooseScene(scope, x))
    const prior = filters[key] || []
    update({
      ...scope,
      filters: {
        ...filters,
        [key]: prior.includes(x) ? prior.filter((y) => x !== y) : [...prior, x],
      },
    })
  }
  const allInbox = ['待整理', '已整理', '全部']
  const choices = keys.filter((key) =>
    key === 'group'
      ? !inbox && (!!options.group.length || !!filters.group?.length)
      : !inbox || (key !== 'category' && key !== 'state' && key !== 'scenes'),
  )
  return (
    <div className="result-set">
      {!embedded && (
        <>
          <div className="catalog-heading">
            <div className="flex">
              {assets && <SidebarToggle sidebar={sidebar} toggleSidebar={toggleSidebar} />}
              <h1 tabIndex={-1}>{heading}</h1>
            </div>
            <div className="flex">
              {page === 'history' && (
                <button className="link" onClick={clear}>
                  清空历史
                </button>
              )}
              {assets && (
                <div className="asset-tools" aria-label="资产管理" role="group">
                  {!reading && (
                    <>
                      <ActionMenu label="导入" icon={FolderInput} choices={imports} align="left" />
                      <button
                        className="compose-entry"
                        onClick={() => actions.manage({ mode: 'compose' })}
                      >
                        <Layers3 />
                        组合使用
                      </button>
                      {!selection.scene && (
                        <button
                          className="selection-entry"
                          aria-pressed={batch}
                          onClick={() => (batch ? selection.leave() : selection.begin())}
                        >
                          <SquareCheckBig />
                          {batch ? '退出选择' : '批量选择'}
                        </button>
                      )}
                    </>
                  )}
                  <ActionMenu label="管理" icon={Settings2} choices={management} />
                </div>
              )}
              {inbox && (
                <button className="secondary" onClick={quick}>
                  <NotebookPen />
                  写随手记
                </button>
              )}
            </div>
          </div>
          {assets && !reading && (
            <>
              {skillFilter && (
                <div className="skill-shortcuts">
                  <button onClick={() => actions.manage({ mode: 'import' })}>
                    <ScanLine />
                    扫描本机 Skill
                  </button>
                  <button onClick={() => actions.manage({ mode: 'collection' })}>
                    <Bookmark />
                    开源收藏
                  </button>
                  <ActionMenu label="批量同步" icon={Upload} choices={sync} />
                </div>
              )}
            </>
          )}
          <SearchBox
            scope={scope}
            update={update}
            input={input}
            exit={page === 'search' ? exit : undefined}
          />
          {page === 'search' && (
            <small className="search-hint">
              全库搜索 · 包含收件箱、{kinds.length} 类资产、插件能力和已保存的开源收藏
            </small>
          )}
        </>
      )}
      {!reading && !inbox && oneScene && personal && (
        <div className="task-scene">
          <strong>{sceneLabel(oneScene)} · 场景资产</strong>
          <button className="secondary" onClick={() => tasks.open({ scene: oneScene })}>
            <Layers3 />
            任务组合{' '}
            <span>
              {tasks.combos.error ? '!' : tasks.combos.list ? tasks.forScene(oneScene).length : '…'}
            </span>
          </button>
        </div>
      )}
      {external && <SourceTabs scope={scope} update={update} />}
      {personal && (
        <>
          <div className="results-head" tabIndex={-1}>
            {external ? (
              <h2 id="group-personal" tabIndex={-1}>
                个人资料
              </h2>
            ) : inbox ? (
              <div className="tabs" role="group" aria-label="整理状态">
                {allInbox.map((label) => (
                  <button
                    key={label}
                    aria-pressed={(filters.state?.[0] || '全部') === label}
                    onClick={() =>
                      update({
                        ...scope,
                        filters: { ...filters, state: label === '全部' ? [] : [label] },
                      })
                    }
                  >
                    {label}
                  </button>
                ))}
              </div>
            ) : (
              embedded && (
                <h2>
                  {!active && batch
                    ? '全部资产'
                    : query
                      ? '搜索结果'
                      : scope.unassigned
                        ? '未设场景'
                        : filters.scenes?.map(sceneLabel).join('、') || '筛选结果'}
                </h2>
              )
            )}
            <span role="status" className="result-count">
              {resultCount}
            </span>
            {external && <small className="personal-label">仅筛选个人资料</small>}
            <div className="filters">
              {choices.map((key) => (
                <select
                  key={key}
                  value=""
                  className={
                    filters[key]?.length || (key === 'scenes' && scope.unassigned) ? 'filtered' : ''
                  }
                  aria-label={dimensions[key] + '筛选'}
                  onChange={(e) =>
                    e.target.selectedOptions[0].hasAttribute('data-unassigned')
                      ? update(chooseScene(scope))
                      : toggle(key, e.target.value)
                  }
                >
                  <option disabled value="">
                    {dimensions[key]}
                    {filters[key]?.length
                      ? ' · ' + filters[key]!.length
                      : key === 'scenes' && scope.unassigned
                        ? ' · 1'
                        : ''}
                  </option>
                  {key === 'scenes' && !inbox && (
                    <option value=":empty" data-unassigned>
                      {scope.unassigned ? '✓ ' : ''}未设场景
                    </option>
                  )}
                  {options[key].map((x) => (
                    <option key={x} value={x}>
                      {filters[key]?.includes(x) ? '✓ ' : ''}
                      {key === 'scenes' ? sceneLabel(x) : x}
                    </option>
                  ))}
                </select>
              ))}
              {active && (
                <button className="link" onClick={() => update(initial(page))}>
                  <X />
                  {embedded && !batch ? '返回首页' : '清除筛选'}
                </button>
              )}
            </div>
            <div className="pair">
              {[List, LayoutGrid].map((Icon, i) => (
                <button
                  aria-label={i ? '卡片视图' : '列表视图'}
                  aria-pressed={grid === !!i}
                  key={i}
                  className={grid === !!i ? 'on' : ''}
                  onClick={() => view(!!i)}
                >
                  <Icon />
                </button>
              ))}
            </div>
          </div>
          {(scope.unassigned || choices.some((k) => filters[k]?.length)) && (
            <div className="chips criteria">
              {scope.unassigned && (
                <button onClick={() => update(chooseScene(scope))}>
                  未设场景
                  <X />
                </button>
              )}
              {choices.map((key) =>
                filters[key]?.map((x) => (
                  <button key={key + x} onClick={() => toggle(key, x)}>
                    {dimensions[key]} · {x}
                    <X />
                  </button>
                )),
              )}
            </div>
          )}
          {!reading && (embedded || page === 'search' || (assets && batch)) && (
            <OrganizeResults
              selection={selection}
              scope={picks}
              actions={actions}
              assets={assets}
            />
          )}
          {actions.search && <SearchStatus search={actions.search} />}
          {results.length ? (
            <Entries
              items={results}
              actions={!reading && batch ? { ...actions, batch: picks.batch } : actions}
              grid={grid}
              words={terms(query)}
              viewed={page === 'history'}
            />
          ) : incomplete || (external && !externalEmpty) ? null : (
            <div className="empty">
              <Search />
              <h3>
                {active
                  ? '没有符合条件的条目'
                  : page === 'favorites'
                    ? '还没有收藏'
                    : '这里还没有内容'}
              </h3>
              <p>
                {active
                  ? '试试更短的关键词，或移除筛选条件。'
                  : page === 'favorites'
                    ? '点亮星标即可加入收藏。'
                    : '可以从模板开始，或先记下一次尝试。'}
              </p>
              {active ? (
                <button className="secondary" onClick={() => update(initial(page))}>
                  重置全部条件
                </button>
              ) : assets && !notes.some((n) => kind(n) !== 'inbox') ? (
                <div className="empty-actions">
                  <button
                    className="secondary"
                    onClick={() => actions.manage({ mode: 'markdown' })}
                  >
                    导入 Markdown
                  </button>
                  <button className="secondary" onClick={() => actions.manage({ mode: 'import' })}>
                    扫描本机 Skill
                  </button>
                </div>
              ) : (
                <button className="secondary" onClick={inbox ? quick : templates}>
                  {inbox ? '写一条记录' : '浏览模板'}
                </button>
              )}
            </div>
          )}
        </>
      )}
      {external && showPlugins && <SnapshotGroup state={external.plugins} />}
      {external && showCollection && <SnapshotGroup state={external.collection} />}
      {!personal && externalEmpty && (
        <div className="empty">
          <Search />
          <h3>没有符合条件的条目</h3>
          <p>试试更短的关键词，或切换搜索来源。</p>
        </div>
      )}
    </div>
  )
}
