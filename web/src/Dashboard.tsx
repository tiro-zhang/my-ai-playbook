import { type ReactNode } from 'react'
import { DocumentMatches, type SearchState } from './DocumentSearch'
import {
  ArrowUpRight,
  ArrowRight,
  Braces,
  CheckCheck,
  Copy,
  Layers3,
  MoreHorizontal,
  PenLine,
  Star,
} from 'lucide-react'
import { ActionMenu, type Choice } from './ActionMenu'
import { types, kind, kinds, copyLabel, type DraftSummary, type Note, type Kind } from './model'
import { type Dimension, Highlight, Matches, classify } from './Lookup'
import { IconButton, when } from '../ui/common'
import { canFill, type Progress } from './Reuse'
import { Capture, type CaptureState } from './Capture'
import type { Management } from './model'
import { sceneKey } from '../shared/scenes.mjs'
import { isMaterial, groupOf } from '../shared/materials.mjs'
import { useTasks } from './TaskLibrary'

const tone = {
  prompts: 'blue',
  sop: 'green',
  skills: 'violet',
  rules: 'teal',
  contexts: 'berry',
  tools: 'orange',
  cases: 'rose',
  principles: 'gold',
  inbox: 'slate',
}
export function Badge({ k, compact = false }: { k: Kind; compact?: boolean }) {
  const { Icon, name } = types[k]
  return (
    <span className={'kind ' + tone[k]}>
      <i>
        <Icon />
      </i>
      {!compact && (k === 'skills' ? 'Skill' : name)}
    </span>
  )
}
export function Templates({ create }: { create: (k: Kind) => void }) {
  return (
    <div className="picker templates">
      {kinds.map((k) => (
        <button key={k} onClick={() => create(k)} className="tile">
          <Badge k={k} compact />
          <span>
            <b>{types[k].name}</b>
            <small>{types[k].desc}</small>
          </span>
          <ArrowRight />
        </button>
      ))}
    </div>
  )
}
export interface Actions {
  search?: SearchState
  manage: (action: Management) => void
  batch?: {
    selected: Set<string>
    toggle: (path: string) => void
    changed: Set<string>
    scene?: string
  }
  open: (n: Note) => void
  star: (n: Note) => void
  copy: (n: Note) => void
  fill: (n: Note) => void
  organize: (n: Note) => void
  filter: (field: Dimension, value: string) => void
  progress: Progress
  favorites: string[]
  organized: Set<string>
  selected?: string
  visits: Map<string, number>
}
type ItemProps = { n: Note; actions: Actions }
function Pick({ n, actions }: ItemProps) {
  const batch = actions.batch
  if (!batch || kind(n) === 'inbox') return null
  const associated =
    batch.scene && n.info.scenes.some((s) => sceneKey(s) === sceneKey(batch.scene!))
  return (
    <label className="asset-pick">
      <input
        type="checkbox"
        aria-label={'选择「' + n.info.title + '」'}
        aria-description={n.path}
        disabled={batch.changed.has(n.path)}
        checked={batch.selected.has(n.path)}
        onChange={() => batch.toggle(n.path)}
      />
      {associated && <small>已关联</small>}
      {batch.changed.has(n.path) && <small>需核对</small>}
    </label>
  )
}
function StarButton({ n, actions }: ItemProps) {
  const chosen = actions.favorites.includes(n.path)
  return (
    <IconButton
      label={(chosen ? '取消收藏' : '收藏') + '「' + n.info.title + '」'}
      className={'favorite ' + (chosen ? 'chosen' : '')}
      pressed={chosen}
      onClick={() => actions.star(n)}
    >
      <Star />
    </IconButton>
  )
}
function ItemMenu({ n, actions }: ItemProps) {
  const k = kind(n)
  const chosen = actions.favorites.includes(n.path)
  const steps = n.reuse?.steps.length || 0
  const extraCopy = k !== 'inbox' && (!!steps || k === 'skills' || canFill(n))
  const choices: Choice[] = [
    {
      label: chosen ? '取消收藏' : '收藏',
      Icon: Star,
      run: () => actions.star(n),
    },
    ...(extraCopy ? [{ label: copyLabel(n), Icon: Copy, run: () => actions.copy(n) }] : []),
  ]
  return (
    <ActionMenu
      label="更多操作"
      ariaLabel={'更多操作「' + n.info.title + '」'}
      icon={MoreHorizontal}
      choices={choices}
      compact
    />
  )
}
export type EntryMode = 'default' | 'home' | 'library'
function Card({
  n,
  actions,
  words,
  showStatus,
  mode = 'default',
}: { words: string[]; showStatus: boolean; mode?: EntryMode } & ItemProps) {
  const k = kind(n),
    steps = n.reuse?.steps.length || 0,
    done = actions.progress.done(n).length
  const status = classify(n, actions.organized)
  const fill = canFill(n)
  const memo = k === 'inbox' && !actions.organized.has(n.path)
  const typed = mode === 'home' || mode === 'library'
  return (
    <article className={'asset-card ' + tone[k] + (n.path === actions.selected ? ' current' : '')}>
      <div className="flex between">
        <Pick n={n} actions={actions} />
        <Badge k={k} />
        {mode === 'library' ? <ItemMenu n={n} actions={actions} /> : <StarButton n={n} actions={actions} />}
      </div>
      <h3>
        <button className="stretch entry" data-path={n.path} onClick={() => actions.open(n)}>
          <Highlight text={n.info.title} words={words} />
        </button>
      </h3>
      {words.length ? (
        <Matches note={n} words={words} />
      ) : (
        <p>{n.info.description || n.info.summary || n.path}</p>
      )}
      {k === 'skills' && <small className="card-entry-path">{n.path}</small>}
      <DocumentMatches note={n} words={words} search={actions.search} />
      <div className="card-actions">
        {showStatus && k === 'inbox' ? (
          <span className="badge" data-status={status}>
            {status}
          </span>
        ) : (
          <span>
            {steps
              ? done === steps
                ? '已完成'
                : done
                  ? done + ' / ' + steps + ' 步'
                  : steps + ' 个步骤'
              : n.info.tools[0] || n.info.scenes[0] || types[k].name}
          </span>
        )}
        {steps ? (
          <button className="mini-action" onClick={() => actions.open(n)}>
            {done === steps ? '查看步骤' : done ? '继续执行' : '开始执行'}
            <ArrowUpRight />
          </button>
        ) : typed && k === 'skills' ? (
          <button className="mini-action" onClick={() => actions.open(n)}>
            打开使用说明
            <ArrowUpRight />
          </button>
        ) : memo ? (
          <button className="mini-action" onClick={() => actions.organize(n)}>
            整理
            <ArrowRight />
          </button>
        ) : (
          <button
            className="mini-action"
            onClick={() => (fill ? actions.fill(n) : actions.copy(n))}
          >
            {fill ? (
              <>
                <Braces />
                填入变量
              </>
            ) : (
              <>
                <Copy />
                {copyLabel(n)}
              </>
            )}
          </button>
        )}
      </div>
    </article>
  )
}
export function Entries({
  items,
  actions,
  grid = false,
  words = [],
  compact = false,
  viewed = false,
  mode = 'default',
}: {
  items: Note[]
  actions: Actions
  grid?: boolean
  words?: string[]
  compact?: boolean
  viewed?: boolean
  mode?: EntryMode
}) {
  const typed = mode === 'home' || mode === 'library'
  if (grid)
    return (
      <div className="card-grid">
        {items.map((n) => (
          <Card
            key={n.path}
            n={n}
            actions={actions}
            words={words}
            showStatus={!compact}
            mode={mode}
          />
        ))}
      </div>
    )
  return (
    <div className={'rows' + (compact ? '' : ' detailed')}>
      {items.map((n) => {
        const k = kind(n),
          status = classify(n, actions.organized),
          steps = n.reuse?.steps.length || 0,
          done = actions.progress.done(n).length
        const time = (viewed && actions.visits.get(n.path)) || n.updated
        const meta = [
          types[k].name,
          ...(k === 'skills' ? [n.path] : []),
          ...(isMaterial(k) ? [groupOf(n.path)] : []),
          ...n.info.tools,
          ...n.info.scenes,
          ...n.info.tags.map((x) => '#' + x),
        ]
        return (
          <article
            key={n.path}
            className={'asset-row' + (n.path === actions.selected ? ' current' : '')}
          >
            <Pick n={n} actions={actions} />
            <button className="row-main entry" data-path={n.path} onClick={() => actions.open(n)}>
              <Badge k={k} compact />
              <span className="row-text">
                <b>
                  <Highlight text={n.info.title} words={words} />
                </b>
                {!!words.length ? (
                  <Matches note={n} words={words} />
                ) : (
                  !compact && (
                    <span className="extract">
                      {n.info.description || n.info.summary || n.path}
                    </span>
                  )
                )}
                <small>
                  <Highlight text={(compact ? meta.slice(0, 2) : meta).join(' · ')} words={words} />
                </small>
              </span>
              {compact ? (
                <span className="label">{n.info.scenes[0] || types[k].name}</span>
              ) : (
                k === 'inbox' && (
                  <span className="badge" data-status={status}>
                    {status}
                  </span>
                )
              )}
              <time
                title={(viewed ? '浏览于 ' : '更新于 ') + new Date(time).toLocaleString()}
                dateTime={new Date(time).toISOString()}
              >
                {when(time)}
              </time>
            </button>
            {k === 'inbox' &&
              (status === '已整理' ? (
                <button className="success" onClick={() => actions.open(n)}>
                  <CheckCheck />
                  已整理
                </button>
              ) : (
                <button className="link" onClick={() => actions.organize(n)}>
                  整理
                  <ArrowRight />
                </button>
              ))}
            {mode !== 'library' && <StarButton n={n} actions={actions} />}
            {typed && steps ? (
              <button
                className="link"
                aria-label={
                  (done === steps ? '查看步骤「' : done ? '继续执行「' : '开始执行「') +
                  n.info.title +
                  '」'
                }
                onClick={() => actions.open(n)}
              >
                {done === steps ? '查看步骤' : done ? '继续执行' : '开始执行'}
                <ArrowUpRight />
              </button>
            ) : typed && k === 'skills' ? (
              <button
                className="link"
                aria-label={'打开使用说明「' + n.info.title + '」'}
                onClick={() => actions.open(n)}
              >
                打开使用说明
                <ArrowUpRight />
              </button>
            ) : (
              <>
                {canFill(n) && (
                  <IconButton
                    label={'填入变量「' + n.info.title + '」'}
                    onClick={() => actions.fill(n)}
                  >
                    <Braces />
                  </IconButton>
                )}
                {(!typed || !canFill(n)) && (
                  <IconButton
                    label={copyLabel(n) + '「' + n.info.title + '」'}
                    onClick={() => actions.copy(n)}
                  >
                    <Copy />
                  </IconButton>
                )}
              </>
            )}
            {mode === 'library' && <ItemMenu n={n} actions={actions} />}
            <DocumentMatches note={n} words={words} search={actions.search} />
          </article>
        )
      })}
    </div>
  )
}
type HomeProps = {
  notes: Note[]
  pending: Note[]
  actions: Actions
  go: (page: string, filter?: string) => void
  create: (k: Kind) => void
  recent: Note[]
  drafts: DraftSummary[]
  restore: (id: string) => void
  capture: CaptureState
  children?: ReactNode
  recentTab: string
  setRecentTab: (tab: string) => void
}
export function Dashboard({
  notes,
  pending,
  actions,
  go,
  create,
  recent,
  drafts,
  restore,
  capture,
  children,
  recentTab,
  setRecentTab,
}: HomeProps) {
  const byPath = new Map(notes.map((n) => [n.path, n]))
  const starred = actions.favorites
    .slice()
    .reverse()
    .flatMap((p) => byPath.get(p) || [])
    .filter((n) => kind(n) !== 'inbox')
  const assets = notes.filter((n) => kind(n) !== 'inbox')
  const recentAssets = recent.filter((n) => kind(n) !== 'inbox')
  const common = starred.length ? starred : recentAssets.length ? recentAssets : assets
  const { recent: recentTasks, open: openTask } = useTasks()
  const running = assets.flatMap((n) => {
    const steps = n.reuse?.steps.length || 0
    const done = actions.progress.done(n).length
    return steps && done > 0 && done < steps ? [{ n, done, steps }] : []
  })
  const viewing = recentTab === '最近浏览' && !!recent.length
  const latest = viewing ? recent : notes
  const next = pending[0]
  return (
    <div className="frame home-layout">
      <div className="home-content">
        {children || (
          <>
            {!!(drafts.length || running.length || recentTasks.length) && (
              <section className="draftList continue-work" aria-label="继续工作">
                <h2>继续工作</h2>
                {drafts.map((d) => (
                  <button
                    key={d.id}
                    aria-label={'继续编辑「' + d.title + '」'}
                    onClick={() => restore(d.id)}
                  >
                    <Badge k={d.category} compact />
                    <span>
                      <b>{d.title}</b>
                      <small>
                        {types[d.category].name} · {when(d.updated)}
                      </small>
                    </span>
                    继续编辑
                    <ArrowRight />
                  </button>
                ))}
                {running.map(({ n, done, steps }) => (
                  <button
                    key={n.path}
                    aria-label={'继续执行「' + n.info.title + '」'}
                    onClick={() => actions.open(n)}
                  >
                    <Badge k={kind(n)} compact />
                    <span>
                      <b>{n.info.title}</b>
                      <small>
                        SOP · 已完成 {done} / {steps} 步
                      </small>
                    </span>
                    继续执行
                    <ArrowRight />
                  </button>
                ))}
                {recentTasks.map((item) => (
                  <button
                    key={item.id}
                    aria-label={'打开组合「' + item.name + '」'}
                    onClick={() => openTask({ scene: item.scene, id: item.id })}
                  >
                    <span className="kind violet">
                      <i>
                        <Layers3 />
                      </i>
                    </span>
                    <span>
                      <b>{item.name}</b>
                      <small>任务组合 · {item.scene}</small>
                    </span>
                    打开组合
                    <ArrowRight />
                  </button>
                ))}
              </section>
            )}
            {!assets.length ? (
              <section className="start-here">
                <div className="onboard">
                  {next ? (
                    <>
                      <small>已存入收件箱 · 可整理成第一篇资产</small>
                      <h2>{next.info.title}</h2>
                      <p className="excerpt">{next.info.summary}</p>
                      <div className="flex">
                        <button className="primary" onClick={() => actions.organize(next)}>
                          <PenLine />
                          整理成资产
                        </button>
                        <button className="secondary" onClick={() => actions.open(next)}>
                          查看原文
                          <ArrowRight />
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <h2>从一次有用的实践开始</h2>
                      <p>记下你让 AI 做了什么、遇到的问题，以及哪次调整起了作用。</p>
                      <div className="flex">
                        <button className="primary" onClick={capture.expand}>
                          <PenLine />
                          写下第一条
                        </button>
                        <button className="secondary" onClick={() => go('templates')}>
                          浏览模板
                          <ArrowRight />
                        </button>
                      </div>
                    </>
                  )}
                </div>
                <div className="section-head">
                  <h2>从模板开始</h2>
                  <small>本地库 · 0 篇资产</small>
                </div>
                <Templates create={create} />
              </section>
            ) : (
              <section className="common-assets">
                <div className="section-head">
                  <h2>常用资产</h2>
                  <button className="more" onClick={() => go(starred.length ? 'favorites' : 'all')}>
                    {starred.length ? '全部收藏' : '全部资产'}
                    <ArrowUpRight />
                  </button>
                </div>
                <Entries items={common.slice(0, 3)} actions={actions} grid compact mode="home" />
              </section>
            )}
            {!!notes.length && (
              <section className="history">
                <div className="section-head">
                  <div className="tabs" role="group" aria-label="最近记录">
                    {[...(recent.length ? ['最近浏览'] : []), '最近更新'].map((t) => (
                      <button
                        key={t}
                        aria-pressed={t === (viewing ? '最近浏览' : '最近更新')}
                        onClick={() => setRecentTab(t)}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                  <button className="more" onClick={() => go(viewing ? 'history' : 'recent')}>
                    查看全部
                    <ArrowUpRight />
                  </button>
                </div>
                <Entries items={latest.slice(0, 6)} actions={actions} viewed={viewing} compact mode="home" />
              </section>
            )}
          </>
        )}
      </div>
      <aside>
        <Capture state={capture} />
        {!!pending.length && (
          <section className="pending">
            <div className="section-head">
              <h2>
                待整理 <span className="count">{pending.length}</span>
              </h2>
              <button className="more" onClick={() => go('inbox', '待整理')}>
                收件箱
                <ArrowUpRight />
              </button>
            </div>
            {pending.slice(0, 4).map((n) => (
              <div key={n.path} className="pending-row">
                <button className="memo-title" data-path={n.path} onClick={() => actions.open(n)}>
                  <span>{n.info.title}</span>
                  <small>{when(n.updated)}</small>
                </button>
                <button
                  className="outline"
                  aria-label={'整理「' + n.info.title + '」'}
                  onClick={() => actions.organize(n)}
                >
                  整理
                </button>
              </div>
            ))}
          </section>
        )}
      </aside>
    </div>
  )
}
