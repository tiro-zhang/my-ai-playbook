import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, FileText, Puzzle, FolderGit2, RotateCcw } from 'lucide-react'
import { api } from './model'
import type { LocatedFile } from './SkillCollection'
import type { PluginReading } from './Plugins'
import { anchor, type Position } from './DocumentSearch'
import { Highlight, terms, type Scope } from './Lookup'
import {
  entryId,
  originId,
  mergeSnapshotHits,
  groupSnapshots,
  type SnapshotHit,
  type Evidence,
} from '../shared/snapshot-results.mjs'
import './snapshot-search.css'

export type Reading = { plugin?: PluginReading; collection?: LocatedFile }
export type Source = 'plugins' | 'collection'
export type SnapshotTarget = {
  library: string
  source: Source
  id: string
  file?: string
  field?: string
  stamp?: string
  version: string
  trigger: string
  position?: Pick<Position, 'offset' | 'length'>
}
type Query = {
  library?: string
  source: Source
  query: string
  category?: string
  visible: boolean
  revision: number
  unfold: string[]
  toggle: (key: string) => void
  visit: (target: SnapshotTarget, data: Reading) => void
}
type Page = { items: SnapshotHit[]; issues: string[]; next?: string }
type Result = Page & { key: string; pending: boolean; failure?: string }
const route = 'search/snapshots'
const moreId = (hit: SnapshotHit, e: Evidence) =>
  JSON.stringify([hit.id, hit.stamp, e.file, e.positions?.at(-1)?.offset])
const message = (error: unknown) =>
  (error as { status?: number }).status === 404
    ? '请重启本机工作台以启用全文检索'
    : (error as Error).message
const empty: SnapshotHit[] = []

export function useSnapshotSearch(options: Query) {
  const { library, source, query, category, visible, revision, unfold, visit } = options
  const [attempt, setAttempt] = useState(0)
  const [response, setResponse] = useState<Result>()
  const [opening, setOpening] = useState('')
  const [failure, setFailure] = useState('')
  const [loadingMore, setLoadingMore] = useState('')
  const active = !!(library && visible && query.trim())
  const payload = { libraryId: library, source, query, category }
  const key = JSON.stringify([payload, attempt, revision])
  const current = active && response?.key === key ? response : undefined
  const hits = current?.items ?? empty
  const pending = active && (current?.pending ?? true)
  const controller = useRef<AbortController | undefined>(undefined)
  const restore = useRef<(() => void) | undefined>(undefined)
  useLayoutEffect(() => {
    setOpening('')
    setFailure('')
    setLoadingMore('')
    return () => controller.current?.abort()
  }, [key, active])
  useLayoutEffect(() => {
    restore.current?.()
    restore.current = undefined
  }, [response])
  useEffect(() => {
    if (!active) {
      if (response?.key !== key) setResponse(undefined)
      return
    }
    if (current && !current.pending) return
    const task = new AbortController()
    const { signal } = task
    async function scan() {
      let items: SnapshotHit[] = [],
        issues: string[] = [],
        cursor: string | undefined
      try {
        do {
          const page = await api<Page>(route, { ...payload, cursor }, signal)
          if (signal.aborted) return
          items = mergeSnapshotHits(items, page.items)
          issues = [...issues, ...page.issues]
          cursor = page.next
          restore.current = anchor()
          setResponse({ key, items, issues, pending: !!cursor })
        } while (cursor)
      } catch (e) {
        if (signal.aborted) return
        // A changed package invalidates all pages already displayed for this source.
        const changed = (e as { status?: number }).status === 409
        setResponse({
          key,
          items: changed ? [] : items,
          issues,
          pending: false,
          failure: message(e),
        })
      }
    }
    const timer = window.setTimeout(scan, 180)
    return () => {
      clearTimeout(timer)
      task.abort()
    }
  }, [active, key])

  // Remember page boundaries, never snippets. Back/forward can reveal the same
  // positions again only after the new query verifies this version.
  const next =
    !pending &&
    !failure &&
    hits
      .flatMap((hit) =>
        hit.evidence
          .filter((e) => e.more && unfold.includes(moreId(hit, e)))
          .map((e) => ({ hit, e })),
      )
      .at(0)
  const cursor = next ? next.e.more : undefined
  useEffect(() => {
    if (!cursor || !next) return
    const task = new AbortController()
    setLoadingMore(cursor)
    void api<Page>(route, { ...payload, cursor }, task.signal)
      .then((page) => {
        if (task.signal.aborted) return
        if (page.items.length !== 1 || page.items[0].stamp !== next.hit.stamp) throw Error()
        setResponse((prev) =>
          prev?.key === key ? { ...prev, items: mergeSnapshotHits(prev.items, page.items) } : prev,
        )
      })
      .catch(() => {
        if (!task.signal.aborted) setFailure('内容已变化，请重新检索')
      })
      .finally(() => {
        if (!task.signal.aborted) setLoadingMore('')
      })
    return () => task.abort()
  }, [key, cursor])

  async function open(
    hit: SnapshotHit,
    file: string | undefined,
    pos: SnapshotTarget['position'],
    trigger: string,
    field?: string,
  ) {
    if (!library) return
    controller.current?.abort()
    const task = new AbortController()
    controller.current = task
    const focus = document.activeElement
    const { id, stamp, version } = hit
    const position = pos && { offset: pos.offset, length: pos.length }
    setFailure('')
    setOpening(trigger)
    try {
      const reading: Reading = {}
      if (stamp) {
        const request = { id, stamp, path: file, ...(source === 'collection' ? { version } : {}) }
        if (source === 'plugins')
          reading.plugin = await api<PluginReading>('plugins/read', request, task.signal)
        else
          reading.collection = await api<LocatedFile>('skill-collection/read', request, task.signal)
      }
      if (
        task.signal.aborted ||
        (document.activeElement !== focus && document.activeElement !== document.body)
      )
        return
      visit({ library, source, id, stamp, version, file, position, trigger, field }, reading)
    } catch {
      if (!task.signal.aborted) {
        setFailure('内容已变化，请重新检索')
        if (document.activeElement === focus) document.getElementById('group-' + source)?.focus()
      }
    } finally {
      if (!task.signal.aborted) setOpening('')
    }
  }
  function retry() {
    document.getElementById('group-' + source)?.focus({ preventScroll: true })
    setAttempt((a) => a + 1)
  }
  const issues = current?.issues ?? []
  const error = failure || current?.failure
  return {
    source,
    query,
    hits,
    issues,
    error,
    open,
    opening,
    pending,
    loadingMore,
    unfold,
    toggle: options.toggle,
    retry,
    incomplete: pending || !!error || !!issues.length,
    restoring: pending || !!next,
  }
}

export type SnapshotState = ReturnType<typeof useSnapshotSearch>
export function SnapshotStatus({ state }: { state: SnapshotState }) {
  const { pending, error, issues, retry } = state
  if (!state.incomplete) return null
  return (
    <div className="document-status snapshot-status" role={error ? 'alert' : 'status'}>
      {pending && <span>正在查找本地原件…</span>}
      {error && <span>检索失败 · {error}</span>}
      {!!issues.length && (
        <details>
          <summary>部分未检索 · {issues.length} 处</summary>
          {issues.map((issue, i) => (
            <p key={i}>{issue}</p>
          ))}
        </details>
      )}
      {(error || !!issues.length) && (
        <button className="link" onClick={retry}>
          <RotateCcw />
          重新检索
        </button>
      )}
    </div>
  )
}

const titleId = (hit: SnapshotHit) => 'title' + entryId(hit)
function EvidenceList({ hit, state }: { hit: SnapshotHit; state: SnapshotState }) {
  if (!hit.evidence.length) return null
  const id = 'evidence' + entryId(hit)
  const expanded = state.unfold.includes(id)
  const words = terms(state.query)
  const fields = hit.evidence.filter((e) => !e.positions)
  const locations = hit.evidence.flatMap((e) => e.positions?.map((p) => ({ e, p })) || [])
  const more = hit.evidence.filter((e) => e.more)
  return (
    <div className="snapshot-evidence">
      {fields.map((e) => {
        const entry = e.entry ?? hit.entry
        const trigger = JSON.stringify([hit.id, entry, e.label])
        return (
          <button
            className="snapshot-field"
            key={trigger}
            data-hit={trigger}
            aria-busy={state.opening === trigger}
            onClick={() => void state.open(hit, entry || undefined, e.position, trigger, e.label)}
          >
            <span>
              {e.member && e.member + ' · '}
              {e.label} · <Highlight words={words} text={e.snippet || ''} />
            </span>
            <ChevronRight />
          </button>
        )
      })}
      {(expanded ? locations : locations.slice(0, 1)).map(({ e, p }) => {
        const trigger = JSON.stringify([hit.id, e.file, p.offset])
        return (
          <button
            key={trigger}
            data-hit={trigger}
            className="doc-hit snapshot-hit"
            aria-busy={state.opening === trigger}
            onClick={() => void state.open(hit, e.file, p, trigger)}
          >
            <FileText />
            <span>
              <span className="doc-location">
                <b>
                  {e.label} · <Highlight words={words} text={e.file!} />
                </b>
                {p.section && (
                  <span>
                    <Highlight words={words} text={p.section} />
                  </span>
                )}
                <small>{p.line ? '第 ' + p.line + ' 行' : '打开文件'}</small>
              </span>
              {p.snippet && (
                <span className="doc-excerpt">
                  <Highlight words={words} text={p.snippet} />
                </span>
              )}
            </span>
            <ChevronRight />
          </button>
        )
      })}
      {(locations.length > 1 || !!more.length) && (
        <div className="doc-expand">
          <button className="link" aria-expanded={expanded} onClick={() => state.toggle(id)}>
            <ChevronDown />
            {expanded ? '收起命中' : '展开更多命中'} · {locations.length}
            {more.length ? '+' : ''} 处
          </button>
          {expanded &&
            more.map((e) => (
              <button
                className="link"
                key={e.file}
                disabled={state.pending || !!state.loadingMore}
                onClick={() => state.toggle(moreId(hit, e))}
              >
                {state.loadingMore === e.more ? '查找中…' : '更多位置 · ' + e.file}
              </button>
            ))}
        </div>
      )}
    </div>
  )
}

function Title({ hit, state }: { hit: SnapshotHit; state: SnapshotState }) {
  const plugin = state.source === 'plugins'
  const Icon = plugin ? Puzzle : FolderGit2
  return (
    <>
      <span className="snapshot-icon">
        <Icon />
      </span>
      <span className="snapshot-text">
        <strong>
          <Highlight words={terms(state.query)} text={hit.title} />
        </strong>
        <small>
          {plugin ? (hit.entry ? 'Skill · ' + hit.name : '插件') : '开源 Skill'} ·{' '}
          {plugin ? hit.version || '未声明版本' : hit.commit.slice(0, 10)} · {hit.source} ·{' '}
          {hit.path}
        </small>
        <small>
          {new Date(hit.saved).toLocaleString()} · {hit.id.slice(-10)}
        </small>
        {hit.description && !hit.evidence.some((e) => e.label === '描述') && (
          <span className="snapshot-description">{hit.description}</span>
        )}
      </span>
      <ChevronRight />
    </>
  )
}

export function SnapshotRows({
  state,
  groups,
  render,
}: {
  state: SnapshotState
  groups: SnapshotHit[][]
  render?: (hit: SnapshotHit) => ReactNode
}) {
  return (
    <div className="snapshot-rows">
      {groups.map((versions) => {
        const id = 'versions' + originId(versions[0])
        const expanded = state.unfold.includes(id)
        return (
          <article className="snapshot-card" key={id}>
            {(expanded ? versions : versions.slice(0, 1)).map((hit, i) => {
              const trigger = titleId(hit)
              return (
                <Fragment key={entryId(hit)}>
                  <div className={'snapshot-version' + (i ? ' older' : '')}>
                    <button
                      className={render ? 'collection-item plugin-card' : 'snapshot-title'}
                      data-hit={trigger}
                      data-plugin={render ? hit.id : undefined}
                      data-member={hit.entry || undefined}
                      aria-busy={state.opening === trigger}
                      onClick={() =>
                        void state.open(hit, hit.entry || undefined, undefined, trigger)
                      }
                    >
                      {render ? render(hit) : <Title hit={hit} state={state} />}
                    </button>
                    <EvidenceList hit={hit} state={state} />
                  </div>
                  {!i && versions.length > 1 && (
                    <button
                      className="link snapshot-fold"
                      aria-expanded={expanded}
                      onClick={() => state.toggle(id)}
                    >
                      <ChevronDown />
                      {expanded ? '收起版本' : '展开版本'} · {versions.length} 个
                      {state.query.trim() ? '命中' : ''}版本
                    </button>
                  )}
                </Fragment>
              )
            })}
          </article>
        )
      })}
    </div>
  )
}

const sources = {
  all: '全部',
  personal: '个人资料',
  plugins: '插件能力',
  collection: '开源收藏',
} as const
export function SourceTabs({ scope, update }: { scope: Scope; update: (s: Scope) => void }) {
  return (
    <div className="source-tabs" role="group" aria-label="搜索来源">
      {(Object.keys(sources) as (keyof typeof sources)[]).map((source) => (
        <button
          key={source}
          aria-pressed={(scope.source || 'all') === source}
          onClick={() => update({ ...scope, source })}
        >
          {sources[source]}
        </button>
      ))}
    </div>
  )
}

export function SnapshotGroup({ state }: { state: SnapshotState }) {
  const groups = groupSnapshots(state.hits)
  const heading = 'group-' + state.source
  return (
    <section aria-labelledby={heading} className="snapshot-group" data-source={state.source}>
      <div className="source-head">
        <h2 tabIndex={-1} id={heading}>
          {sources[state.source]}
        </h2>
        <span role="status">
          {state.incomplete ? '已找到 ' : ''}
          {groups.length} 条
        </span>
      </div>
      <SnapshotStatus state={state} />
      <SnapshotRows state={state} groups={groups} />
    </section>
  )
}
