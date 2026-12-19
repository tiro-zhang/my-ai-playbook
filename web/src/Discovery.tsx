import { type RefObject, useState, useEffect } from 'react'
import {
  Bookmark,
  Puzzle,
  FolderInput,
  Settings2,
  Blocks,
  ScanLine,
  Upload,
  SquareCheckBig,
  Trash2,
  ArchiveRestore,
} from 'lucide-react'
import {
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
import { Scenes, SearchBox } from './Header'
import { ActionMenu, type Choice } from './ActionMenu'
import { type Dimension, type Scope, terms, keys, initial, dimensions } from './Lookup'

export const hasFilters = (scope: Scope) =>
  !!(scope.query || Object.values(scope.filters).some((list) => list?.length))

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
  const active =
    scope.page === 'all' || scope.page === 'home' || scope.page === 'search'
      ? scope.filters.category
      : undefined
  return (
    <aside className="asset-index" aria-label="资产分类">
      <h2>资产分类</h2>
      <button
        aria-pressed={scope.page === 'all' && !active?.length}
        onClick={() => update(initial('all'))}
      >
        全部资产<small>{notes.filter((n) => kind(n) !== 'inbox').length}</small>
      </button>
      {kinds.map((k) => {
        const label = types[k].name
        const pressed = scope.page === k || active?.includes(label) || false
        return (
          <button
            key={k}
            aria-pressed={pressed}
            onClick={() => update({ ...initial('all'), filters: { category: [label] } })}
          >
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
      {scope.page === 'plugins' && (
        <>
          <h2>场景</h2>
          <Scenes side scope={scope} update={update} />
        </>
      )}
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
}: {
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
  const inbox = page === 'inbox'
  const assets = page === 'all' || kinds.some((k) => k === page)
  const [batch, setBatch] = useState(false)
  const [paths, setPaths] = useState<string[]>([])
  const selected = new Set(paths)
  const picked = notes.filter((n) => kind(n) !== 'inbox' && selected.has(n.path))
  const togglePath = (path: string) =>
    setPaths((prev) => (prev.includes(path) ? prev.filter((p) => p !== path) : [...prev, path]))
  const skillFilter =
    page === 'skills' ||
    (filters.category?.length === 1 && filters.category[0] === types.skills.name)
  useEffect(() => {
    if (!batch) return
    const live = new Set(notes.map((n) => n.path))
    setPaths((prev) => prev.filter((p) => live.has(p)))
  }, [notes, batch])
  const options: Record<Dimension, string[]> = {
    group: unique(
      notes
        .filter((n) => {
          const k = kind(n)
          return (
            isMaterial(k) &&
            (!kinds.some((x) => page === x) || page === k) &&
            (!filters.category?.length || filters.category.includes(types[k].name))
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
  const active = hasFilters(scope)
  const imports: Choice[] = [
    { label: '扫描插件', Icon: Puzzle, run: () => actions.manage({ mode: 'scanPlugins' }) },
  ]
  const management: Choice[] = [{ label: '插件库', Icon: Puzzle, run: plugins }]
  function toggle(key: Dimension, x: string) {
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
      : !inbox || (key !== 'category' && key !== 'state'),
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
              {assets && !reading && (
                <>
                  <button className="secondary" onClick={templates}>
                    <FileStack />
                    模板中心
                  </button>
                  <button className="secondary" onClick={stats}>
                    <BarChart3 />
                    查看统计
                  </button>
                </>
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
              <div className="asset-tools" aria-label="资产管理" role="group">
                <div className="material-tools">
                  <button
                    className="compose-entry"
                    onClick={() => actions.manage({ mode: 'compose' })}
                  >
                    <Layers3 />
                    组合使用
                  </button>
                  <button onClick={() => actions.manage({ mode: 'scanRules' })}>
                    <FileSearch />
                    扫描本机规则
                  </button>
                  <button onClick={() => actions.manage({ mode: 'markdown' })}>
                    <FileInput />
                    导入 Markdown
                  </button>
                </div>
                <div className="sync-tools">
                  <button
                    className="skill-filter"
                    aria-pressed={skillFilter}
                    onClick={() =>
                      update({
                        ...scope,
                        page: 'all',
                        filters: {
                          ...scope.filters,
                          group: [],
                          category: skillFilter ? [] : [types.skills.name],
                        },
                      })
                    }
                  >
                    <Blocks />
                    Skills <span>{notes.filter((n) => kind(n) === 'skills').length}</span>
                  </button>
                  <button onClick={() => actions.manage({ mode: 'collection' })}>
                    <Bookmark />
                    开源收藏
                  </button>
                  <button onClick={() => actions.manage({ mode: 'tools' })}>
                    <Settings2 />
                    管理工具
                  </button>
                  <button onClick={() => actions.manage({ mode: 'import' })}>
                    <ScanLine />
                    扫描本机 Skill
                  </button>
                  <button onClick={() => actions.manage({ mode: 'multi' })}>
                    <Upload />
                    同步到工具
                  </button>
                  <button onClick={() => actions.manage({ mode: 'export' })}>
                    <Upload />
                    同步到 Codex
                  </button>
                </div>
                <div className="organize-tools">
                  <ActionMenu label="导入" icon={FolderInput} choices={imports} align="left" />
                  <button
                    aria-pressed={batch}
                    onClick={() => {
                      setBatch(!batch)
                      setPaths([])
                    }}
                  >
                    <SquareCheckBig />
                    {batch ? '退出选择' : '批量选择'}
                  </button>
                  <button onClick={() => actions.manage({ mode: 'trash' })}>
                    <ArchiveRestore />
                    回收站
                  </button>
                  <ActionMenu label="管理" icon={Settings2} choices={management} />
                </div>
              </div>
              {batch && (
                <div className="batch-strip">
                  <details>
                    <summary>已选 {picked.length} 项</summary>
                    <div>
                      {picked.length
                        ? picked.map((n) => (
                            <button
                              key={n.path}
                              title={n.path}
                              onClick={() => togglePath(n.path)}
                              aria-label={'取消选择「' + n.info.title + '」'}
                            >
                              {n.info.title}
                              <X />
                            </button>
                          ))
                        : '勾选要移入回收站的资产'}
                    </div>
                  </details>
                  <button
                    disabled={!picked.length}
                    className="delete-selection"
                    onClick={() =>
                      actions.manage({ mode: 'delete', paths: picked.map((n) => n.path) })
                    }
                  >
                    <Trash2 />
                    删除所选
                  </button>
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
            <small className="search-hint">全库搜索 · 包含收件箱和 {kinds.length} 类资产</small>
          )}
          {!inbox && !reading && <Scenes scope={scope} update={update} />}
        </>
      )}
      <div className="results-head">
        {inbox ? (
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
          embedded && <h2>{query ? '搜索结果' : filters.scenes?.join('、') || '筛选结果'}</h2>
        )}
        <span role="status" className="result-count">
          {results.length} 条
        </span>
        <div className="filters">
          {choices.map((key) => (
            <select
              key={key}
              value=""
              className={filters[key]?.length ? 'filtered' : ''}
              aria-label={dimensions[key] + '筛选'}
              onChange={(e) => toggle(key, e.target.value)}
            >
              <option disabled value="">
                {dimensions[key]}
                {filters[key]?.length ? ' · ' + filters[key]!.length : ''}
              </option>
              {options[key].map((x) => (
                <option key={x} value={x}>
                  {filters[key]?.includes(x) ? '✓ ' : ''}
                  {x}
                </option>
              ))}
            </select>
          ))}
          {active && (
            <button className="link" onClick={() => update(initial(page))}>
              <X />
              {embedded ? '返回首页' : '清除筛选'}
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
      {choices.some((k) => filters[k]?.length) && (
        <div className="chips criteria">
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
      {results.length ? (
        <Entries
          items={results}
          actions={
            assets && !reading && batch
              ? { ...actions, batch: { selected, toggle: togglePath } }
              : actions
          }
          grid={grid}
          words={terms(query)}
          viewed={page === 'history'}
        />
      ) : (
        <div className="empty">
          <Search />
          <h3>
            {active ? '没有符合条件的条目' : page === 'favorites' ? '还没有收藏' : '这里还没有内容'}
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
          ) : (
            <button className="secondary" onClick={inbox ? quick : templates}>
              {inbox ? '写一条记录' : '浏览模板'}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
