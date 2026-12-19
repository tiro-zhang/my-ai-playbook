import { type ReactNode } from 'react'
import { DocumentMatches, type SearchState } from './DocumentSearch'
import {
  ArrowUpRight,
  ArrowRight,
  Braces,
  CheckCheck,
  Copy,
  Inbox,
  PenLine,
  Star,
} from 'lucide-react'
import { types, kind, kinds, copyLabel, type DraftSummary, type Note, type Kind } from './model'
import { type Dimension, Highlight, Matches, classify } from './Lookup'
import { IconButton, when } from '../ui/common'
import { canFill, type Progress } from './Reuse'
import { Capture, type CaptureState } from './Capture'
import type { Management } from './model'
import { sceneKey } from '../shared/scenes.mjs'
import { isMaterial, groupOf } from '../shared/materials.mjs'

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
function Card({
  n,
  actions,
  words,
  showStatus,
}: { words: string[]; showStatus: boolean } & ItemProps) {
  const k = kind(n),
    steps = n.reuse?.steps.length || 0,
    done = actions.progress.done(n).length
  const status = classify(n, actions.organized)
  const fill = canFill(n)
  const memo = k === 'inbox' && !actions.organized.has(n.path)
  return (
    <article className={'asset-card ' + tone[k] + (n.path === actions.selected ? ' current' : '')}>
      <div className="flex between">
        <Pick n={n} actions={actions} />
        <Badge k={k} />
        <StarButton n={n} actions={actions} />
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
        {showStatus ? (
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
}: {
  items: Note[]
  actions: Actions
  grid?: boolean
  words?: string[]
  compact?: boolean
  viewed?: boolean
}) {
  if (grid)
    return (
      <div className="card-grid">
        {items.map((n) => (
          <Card key={n.path} n={n} actions={actions} words={words} showStatus={!compact} />
        ))}
      </div>
    )
  return (
    <div className={'rows' + (compact ? '' : ' detailed')}>
      {items.map((n) => {
        const k = kind(n),
          status = classify(n, actions.organized)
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
                k !== 'inbox' && (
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
            <StarButton n={n} actions={actions} />
            {canFill(n) && (
              <IconButton
                label={'填入变量「' + n.info.title + '」'}
                onClick={() => actions.fill(n)}
              >
                <Braces />
              </IconButton>
            )}
            <IconButton
              label={copyLabel(n) + '「' + n.info.title + '」'}
              onClick={() => actions.copy(n)}
            >
              <Copy />
            </IconButton>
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
  const viewing = recentTab === '最近浏览'
  const latest = viewing ? recent : notes
  const next = pending[0]
  return (
    <div className="frame home-layout">
      <div className="home-content">
        {children || (
          <>
            {!!drafts.length && (
              <section className="draftList">
                <h2>
                  继续编辑 <span className="count">{drafts.length}</span>
                </h2>
                {drafts.map((d) => (
                  <button key={d.id} onClick={() => restore(d.id)}>
                    <Badge k={d.category} compact />
                    <span>
                      <b>{d.title}</b>
                      <small>
                        {types[d.category].name} · {when(d.updated)}
                      </small>
                    </span>
                    恢复草稿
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
              <section>
                <div className="section-head">
                  <h2>常用资产</h2>
                  <button className="more" onClick={() => go('favorites')}>
                    全部收藏
                    <ArrowUpRight />
                  </button>
                </div>
                {starred.length ? (
                  <Entries items={starred.slice(0, 3)} actions={actions} grid compact />
                ) : (
                  <div className="first-star">
                    <Star />
                    <span>给常用资产加星，下次就能从这里直接复用。</span>
                    <button className="link" onClick={() => go('all')}>
                      浏览资产库
                      <ArrowRight />
                    </button>
                  </div>
                )}
              </section>
            )}
            {!!notes.length && (
              <section className="history">
                <div className="section-head">
                  <div className="tabs" role="group" aria-label="最近记录">
                    {['最近浏览', '最近更新'].map((t) => (
                      <button
                        key={t}
                        aria-pressed={recentTab === t}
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
                {latest.length ? (
                  <Entries items={latest.slice(0, 6)} actions={actions} viewed={viewing} compact />
                ) : (
                  <div className="calm">
                    打开过的记录会出现在这里。
                    <button className="link" onClick={() => setRecentTab('最近更新')}>
                      查看最近更新
                    </button>
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </div>
      <aside>
        <Capture state={capture} />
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
          {pending.length ? (
            pending.slice(0, 4).map((n) => (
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
            ))
          ) : (
            <div className="calm">
              <Inbox />
              <span>
                {notes.some((n) => kind(n) === 'inbox')
                  ? '全部整理完了'
                  : '随手记的内容会出现在这里'}
              </span>
            </div>
          )}
        </section>
      </aside>
    </div>
  )
}
