import {
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  CornerDownLeft,
  FilePenLine,
  GalleryVerticalEnd,
  Inbox,
  NotebookPen,
  PenLine,
  Sparkles,
  X,
} from 'lucide-react'
import { Hero, SearchBox, Scenes, Rows, Card, Empty, navItems } from './components'
import { kinds, when, type Entry } from './library'
import { type UI } from './useWorkspace'
export function Capture({ ui, inModal = false }: { ui: UI; inModal?: boolean }) {
  const text = ui.data.note,
    ready = !!text.trim()
  return (
    <section className={'jot ' + (inModal ? 'enlarged' : '')}>
      {!inModal && (
        <svg
          className="clip"
          aria-hidden="true"
          viewBox="0 0 50 66"
          fill="none"
          stroke="currentColor"
          strokeWidth="3.2"
          strokeLinecap="round"
        >
          <path d="M42 26 28 52c-9 15-28 4-20-11L26 9C33-3 48 4 42 16L25 46c-4 8-13 3-9-4l13-24" />
        </svg>
      )}
      <div className="flex jot-title">
        <FilePenLine />
        <h2>随手记</h2>
        {ready && <small>{ui.storageFailed ? '本次会话' : '草稿已保留'}</small>}
      </div>
      <textarea
        aria-label="随手记内容"
        data-first
        value={text}
        onChange={(e) => ui.update({ note: e.target.value })}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault()
            ui.capture()
          }
        }}
        placeholder="刚刚试出了什么好用的方法？"
        rows={inModal ? 6 : 3}
      />
      <div className="jot-actions">
        {ready ? (
          <button onClick={() => ui.capture(true)} title="先存入收件箱，再预览整理请求">
            <Sparkles />
            交给 Codex
          </button>
        ) : (
          <span className="hint">⌘ + Enter 保存</span>
        )}
        <button disabled={!ready} onClick={() => ui.capture()}>
          存入收件箱
          <CornerDownLeft />
        </button>
      </div>
    </section>
  )
}
function InboxPanel({ ui }: { ui: UI }) {
  return (
    <section className="pending">
      <div className="section-head">
        <h2>
          待整理 <span className="count">{ui.todo.length}</span>
        </h2>
        <button className="more" onClick={() => ui.move({ page: 'inbox' })}>
          收件箱
          <ArrowUpRight />
        </button>
      </div>
      {ui.todo.length ? (
        ui.todo.slice(0, 4).map((n) => (
          <div key={n.id} className="pending-row">
            <button className="memo-title" onClick={() => ui.open(n)}>
              <span>{n.title}</span>
              <small>{when(n.updated)}</small>
            </button>
            <button
              className="outline"
              aria-label={'整理「' + n.title + '」'}
              onClick={() => ui.popup({ view: 'edit', source: n, kind: 'SOP' })}
            >
              整理
            </button>
          </div>
        ))
      ) : (
        <div className="calm">
          <Inbox />
          <span>{ui.inbox.length ? '全部整理完了' : '随手记的内容会出现在这里'}</span>
        </div>
      )}
    </section>
  )
}
function QuickStart({ ui }: { ui: UI }) {
  const next = ui.todo[0]
  if (next)
    return (
      <div className="onboard">
        <span className="empty-emblem">
          <Inbox />
        </span>
        <small>已存入收件箱 · 下一步可整理成资产</small>
        <h2>{next.title}</h2>
        {next.body !== next.title && <p className="excerpt">{next.body}</p>}
        <div className="flex">
          <button
            className="primary"
            onClick={() => ui.popup({ view: 'edit', source: next, kind: 'SOP' })}
          >
            <PenLine />
            整理成资产
          </button>
          <button className="secondary" onClick={() => ui.open(next)}>
            查看原文
            <ArrowRight />
          </button>
        </div>
        <small>整理完成后仍可从资产回到原文。</small>
      </div>
    )
  return (
    <div className="onboard">
      <span className="empty-emblem">
        <GalleryVerticalEnd />
      </span>
      <h2>从一次有用的实践开始</h2>
      <p>记下做了什么、遇到了什么问题、哪种调整起了作用。下次遇到相同任务，就有了可以复用的起点。</p>
      <div className="flex">
        <button className="primary" onClick={() => ui.popup({ view: 'capture' })}>
          <PenLine />
          写下第一条
        </button>
        <button className="secondary" onClick={() => ui.changeMode('demo')}>
          体验示例库
          <ArrowRight />
        </button>
      </div>
      <small>两个体验库相互独立，切换不会清空已写内容。</small>
    </div>
  )
}
function Shelves({ ui }: { ui: UI }) {
  const { starred, assets, recent, recentTab } = ui
  const latest = assets.slice().sort((a, b) => b.updated - a.updated)
  const visible = recentTab === '最近浏览' ? recent : latest
  return (
    <div className="shelves">
      <section>
        <div className="section-head">
          <h2>常用资产</h2>
          <button className="more" onClick={() => ui.move({ page: 'starred' })}>
            全部收藏
            <ArrowUpRight />
          </button>
        </div>
        {starred.length ? (
          <div className="card-grid">
            {starred.slice(0, 3).map((n) => (
              <Card key={n.id} ui={ui} entry={n} />
            ))}
          </div>
        ) : (
          <Empty
            ui={ui}
            title="收藏一篇常用的资产"
            hint="在资产旁点亮星标，下一次就能从这里直接复用。"
            action={
              <button className="secondary" onClick={() => ui.move({ page: 'library' })}>
                浏览资产库
                <ArrowRight />
              </button>
            }
          />
        )}
      </section>
      <section className="history">
        <div className="section-head">
          <div className="tabs" role="group" aria-label="最近记录">
            {(['最近浏览', '最近更新'] as const).map((t) => (
              <button key={t} aria-pressed={t === recentTab} onClick={() => ui.setRecentTab(t)}>
                {t}
              </button>
            ))}
          </div>
          <button className="more" onClick={() => ui.move({ page: 'library' })}>
            资产库
            <ArrowUpRight />
          </button>
        </div>
        {visible.length ? (
          <Rows items={visible.slice(0, 6)} ui={ui} viewed={recentTab === '最近浏览'} />
        ) : (
          <div className="calm">打开过的资产会保留在这里。</div>
        )}
      </section>
    </div>
  )
}
function SearchResults({ ui }: { ui: UI }) {
  const { route: r } = ui
  const query = (r.query || '').trim().toLowerCase()
  const home = r.page === 'home',
    inbox = r.page === 'inbox'
  const words = [...new Set(query.split(/\s+/).filter(Boolean))]
  const includeNotes = (home || r.page === 'library') && (words.length > 0 || r.type === '随手记')
  const pool = inbox
    ? ui.inbox
    : r.page === 'starred'
      ? ui.starred
      : includeNotes
        ? ui.data.entries
        : ui.assets
  const match = (v: string) => words.filter((x) => v.toLowerCase().includes(x)).length
  function result(n: Entry) {
    if (
      (r.scene && !n.scenes.includes(r.scene)) ||
      (r.tool && !n.tools.includes(r.tool)) ||
      (r.tag && !n.tags.includes(r.tag)) ||
      (r.type && n.kind !== r.type)
    )
      return []
    if (inbox && r.done !== 'all' && ui.organized.has(n.id) !== (r.done === 'yes')) return []
    const titleHit = match(n.title)
    if (
      titleHit < words.length &&
      match(
        [
          n.title,
          n.kind,
          n.summary,
          ...n.scenes,
          ...n.tools,
          ...n.tags,
          n.body,
          n.snippet,
          ...(n.steps || []),
        ].join('\n'),
      ) !== words.length
    )
      return []
    return [
      { n, score: match([n.title, ...n.tools].join(' ')) + (n.title.toLowerCase() === query ? 3 : 0) },
    ]
  }
  const found = pool
    .flatMap(result)
    .sort(
      (a, b) =>
        b.score - a.score ||
        Number(a.n.kind === '随手记') - Number(b.n.kind === '随手记') ||
        b.n.updated - a.n.updated,
    )
    .map((x) => x.n)
  const filtered = r.type || r.tool || r.tag || r.query || r.scene
  const clear = () => ui.move({ page: r.page }, true)
  const options = (key: 'type' | 'tool' | 'tag', name: string, values: string[]) => (
    <select
      className={r[key] ? 'filtered' : ''}
      aria-label={name + '筛选'}
      value={r[key] || ''}
      onChange={(e) => ui.filter({ [key]: e.target.value || undefined })}
    >
      <option value="">全部{name}</option>
      {[...new Set([...values, r[key]])].filter(Boolean).map((x) => (
        <option key={x} value={x}>
          {x}
        </option>
      ))}
    </select>
  )
  return (
    <div className="result-set">
      <div className="results-head">
        {inbox ? (
          <div className="tabs" role="group" aria-label="整理状态">
            {[
              ['no', '待整理'],
              ['yes', '已整理'],
              ['all', '全部'],
            ].map(([key, value]) => (
              <button
                key={key}
                aria-pressed={(r.done || 'no') === key}
                onClick={() => ui.filter({ done: key })}
              >
                {value}
              </button>
            ))}
          </div>
        ) : (
          <h2>{r.query?.trim() ? '搜索结果' : r.scene || '全部内容'}</h2>
        )}
        <span className="result-count" role="status">
          {found.length} 条
        </span>
        <div className="filters">
          {!inbox && (
            <>
              {options('type', '类型', [...kinds, ...(includeNotes ? ['随手记'] : [])])}
              {options(
                'tool',
                '工具',
                ui.assets.flatMap((n) => n.tools),
              )}
              {options(
                'tag',
                '标签',
                ui.assets.flatMap((n) => n.tags),
              )}
            </>
          )}
          {filtered && (
            <button className="link" onClick={clear}>
              <X />
              {home ? '返回首页' : '重置'}
            </button>
          )}
        </div>
      </div>
      {found.length ? (
        <Rows items={found} ui={ui} words={words} detailed />
      ) : filtered ? (
        <Empty
          ui={ui}
          title="没有找到符合条件的记录"
          hint="试试更短的词，或清除当前筛选条件。"
          action={
            <button className="secondary" onClick={clear}>
              清除筛选
            </button>
          }
        />
      ) : inbox ? (
        <Empty
          ui={ui}
          title={r.done === 'yes' ? '还没有整理成果' : '没有待整理的记录'}
          hint="记下一次尝试，再从原文整理成一篇可复用的资产。"
          action={
            <button className="primary" onClick={() => ui.popup({ view: 'capture' })}>
              写随手记
            </button>
          }
        />
      ) : r.page === 'starred' ? (
        <Empty
          ui={ui}
          title="还没有收藏"
          hint="在资产旁点亮星标，即可在这里找到它。"
          action={
            <button className="secondary" onClick={() => ui.move({ page: 'library' })}>
              打开资产库
            </button>
          }
        />
      ) : (
        <Empty ui={ui} />
      )}
    </div>
  )
}
export function Home({ ui }: { ui: UI }) {
  const { route: r } = ui
  const searching = !!(r.query || r.scene || r.type || r.tool || r.tag)
  return (
    <>
      <Hero ui={ui} />
      <div className={'frame home-layout ' + (searching ? 'search-view' : '')}>
        <div className="home-content">
          {searching ? (
            <SearchResults ui={ui} />
          ) : ui.assets.length ? (
            <Shelves ui={ui} />
          ) : (
            <QuickStart ui={ui} />
          )}
        </div>
        <aside>
          <Capture ui={ui} />
          <InboxPanel ui={ui} />
        </aside>
      </div>
    </>
  )
}
export function Library({ ui }: { ui: UI }) {
  const { page } = ui.route
  const title = navItems.find((item) => item.page === page)?.name
  return (
    <div className="frame secondary-layout">
      <div className="catalog-heading">
        <h1>{title}</h1>
        {page === 'library' && (
          <button className="secondary" onClick={() => ui.popup({ view: 'statistics' })}>
            <BarChart3 />
            查看统计
          </button>
        )}
        {page === 'inbox' && (
          <button className="secondary" onClick={() => ui.popup({ view: 'capture' })}>
            <NotebookPen />
            写随手记
          </button>
        )}
      </div>
      <SearchBox ui={ui} />
      {page !== 'inbox' && <Scenes ui={ui} />}
      <SearchResults ui={ui} />
    </div>
  )
}
