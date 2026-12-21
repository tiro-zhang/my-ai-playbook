import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, FileText, RotateCcw } from 'lucide-react'
import { api, entryRef, kind, type Data, type EntryRef, type Note } from './model'
import { excerpts } from '../shared/excerpts.mjs'
import { Highlight, matchCandidates, type Scope } from './Lookup'
import { prepareHit, type PreparedHit } from './PersonalSkill'
import type { Place } from './Navigation'

export type Position = {
  offset: number
  length: number
  line: number
  bodyLine?: number
  section?: string
  title?: boolean
  snippet: string
}
export type DocumentHit = {
  path: string
  file: string
  documentVersion: string
  matched: number[]
  positions: Position[]
  more?: string
}
type Issue = { path: string; reason: string }
type Page = { documents: DocumentHit[]; issues: Issue[]; next?: string }
type Query = { query: string; items: EntryRef[] }
type Session = { batches: Query[]; signature: string; round: number }
type Result = {
  session: Session
  documents: DocumentHit[]
  issues: Issue[]
  pending: boolean
}
const route = 'assets/skill-document-search'
const hitKey = (doc: DocumentHit, p: Position) =>
  JSON.stringify([doc.path, doc.file, doc.documentVersion, p.offset])

export function anchor() {
  const listing = document.querySelector<HTMLElement>('.listing')
  const parent = listing?.scrollTop ? listing : window
  const top = parent === window ? 0 : listing!.getBoundingClientRect().top
  if ((listing?.scrollTop || window.scrollY) === 0) return
  const first = Array.from(
    document.querySelectorAll<HTMLElement>('.result-set article,.plugin-list article'),
  ).find((a) => a.getBoundingClientRect().bottom > top && a.offsetHeight)
  if (!first || first.getBoundingClientRect().top > top + 32) return
  const before = first.getBoundingClientRect().top
  return () => {
    if (first.isConnected) parent.scrollBy(0, first.getBoundingClientRect().top - before)
  }
}

export function useDocumentSearch(
  data: Data | undefined,
  candidates: Note[],
  scope: Scope,
  history: string[],
  current: Place | undefined,
  blocked: boolean,
  openHit: (note: Note, prepared: PreparedHit, position: Position, key: string) => void,
  reload: () => Promise<Data | undefined>,
  openEntry: (note: Note, position?: Position, key?: string) => void,
  toggle: (key: string) => void,
) {
  const items = scope.query.trim()
    ? candidates.filter((n) => kind(n) === 'skills').map(entryRef)
    : []
  const signature = JSON.stringify([
    data?.libraryId,
    scope.page,
    scope.query,
    scope.filters,
    scope.unassigned,
    items,
  ])
  const [round, retry] = useState(0)
  const session = useMemo<Session>(() => {
    const batches = []
    for (let i = 0; i < items.length; i += 16)
      batches.push({ query: scope.query, items: items.slice(i, i + 16) })
    return { batches, signature, round }
  }, [signature, data?.notes, round])
  const [response, setResponse] = useState<Result>()
  const expanded = useMemo(() => new Set(scope.unfolded), [scope.unfolded])
  const [failure, setFailure] = useState<{ key: string; message: string }>()
  const [opening, setOpening] = useState('')
  const [loadingMore, setLoadingMore] = useState('')
  const openingRef = useRef<AbortController | undefined>(undefined)
  const loadingRef = useRef<AbortController | undefined>(undefined)
  const restore = useRef<(() => void) | undefined>(undefined)
  const result = response?.session === session ? response : undefined
  const pending = result?.pending ?? !!session.batches.length
  const issues = result?.issues || []
  const matched = matchCandidates(candidates, scope, history, result?.documents)
  useLayoutEffect(() => {
    setFailure(undefined)
    setLoadingMore('')
    return () => loadingRef.current?.abort()
  }, [session])
  useLayoutEffect(() => {
    setOpening('')
    return () => openingRef.current?.abort()
  }, [session, current, blocked])
  useLayoutEffect(() => {
    restore.current?.()
    restore.current = undefined
  }, [response])

  useEffect(() => {
    if (!session.batches.length) {
      setResponse(undefined)
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    // Retain positions already requested by this user only after the new scan
    // verifies the very same document. An explicit retry must get fresh cursors.
    const revealed = new Map<string, DocumentHit>()
    if (response?.session.signature === session.signature && response.session.round === round) {
      for (const d of response.documents) revealed.set(d.documentVersion, d)
    }
    async function run() {
      const documents: DocumentHit[] = [],
        issues: Issue[] = []
      function publish(pending: boolean) {
        if (signal.aborted) return
        restore.current = anchor()
        setResponse({ session, documents: [...documents], issues: [...issues], pending })
      }
      for (const [i, batch] of session.batches.entries()) {
        let cursor: string | undefined
        try {
          do {
            const page: Page = await api<Page>(route, { ...batch, cursor }, signal)
            if (signal.aborted) return
            for (const doc of page.documents) {
              const prior = revealed.get(doc.documentVersion)
              documents.push(prior && prior.positions.length > doc.positions.length ? prior : doc)
            }
            issues.push(...page.issues)
            cursor = page.next
            publish(!!cursor || i < session.batches.length - 1)
          } while (cursor)
        } catch (error) {
          if (signal.aborted) return
          const e = error as Error & { status?: number }
          if (e.status === 404) {
            issues.push({ path: '个人 Skill', reason: '请重启本机工作台以查找包内文档' })
            publish(false)
            return
          }
          issues.push({ path: batch.items.map((n) => n.path).join('、'), reason: e.message })
          publish(i < session.batches.length - 1)
        }
      }
    }
    const timer = setTimeout(() => void run(), 160)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [session])

  async function more(doc: DocumentHit) {
    const batch = session.batches.find((b) => b.items.some((n) => n.path === doc.path))
    if (!doc.more || !batch || loadingMore || pending) return
    const controller = new AbortController()
    loadingRef.current = controller
    setFailure(undefined)
    setLoadingMore(doc.documentVersion)
    try {
      const page = await api<Page>(route, { ...batch, cursor: doc.more }, controller.signal)
      if (controller.signal.aborted) return
      const next = page.documents[0]
      if (next?.documentVersion !== doc.documentVersion) throw Error('文件已变化')
      setResponse((value) =>
        value?.session === session
          ? {
              ...value,
              documents: value.documents.map((d) =>
                d === doc ? { ...next, positions: [...doc.positions, ...next.positions] } : d,
              ),
            }
          : value,
      )
    } catch {
      if (!controller.signal.aborted)
        setFailure({ key: doc.documentVersion, message: '文件已变化或检索已过期，请重新检索' })
    } finally {
      if (!controller.signal.aborted) setLoadingMore('')
    }
  }
  async function open(note: Note, doc: DocumentHit, position: Position) {
    openingRef.current?.abort()
    const controller = new AbortController()
    openingRef.current = controller
    const key = hitKey(doc, position)
    const focus = document.activeElement
    setOpening(key)
    setFailure(undefined)
    try {
      const file = await prepareHit(note, doc, controller.signal)
      if (
        controller.signal.aborted ||
        (document.activeElement !== focus && document.activeElement !== document.body)
      )
        return
      openHit(note, file, position, key)
    } catch (error) {
      if (!controller.signal.aborted)
        setFailure({
          key,
          message:
            (error as { status?: number }).status === 409
              ? '文件已变化，请重新检索'
              : '暂时无法打开文档，请重新检索',
        })
    } finally {
      if (!controller.signal.aborted) setOpening('')
    }
  }
  async function entry(note: Note, position?: Position, key = note.path) {
    openingRef.current?.abort()
    const task = new AbortController()
    openingRef.current = task
    const focus = document.activeElement
    setOpening(key)
    setFailure(undefined)
    try {
      const library = await api<Data>('library', undefined, task.signal)
      if (
        task.signal.aborted ||
        (document.activeElement !== focus && document.activeElement !== document.body)
      )
        return
      if (
        library.libraryId !== data?.libraryId ||
        !library.notes.some((n) => n.path === note.path && n.revision === note.revision)
      )
        throw Error()
      openEntry(note, position, key)
    } catch {
      if (!task.signal.aborted) setFailure({ key: note.path, message: '内容已变化，请重新检索' })
    } finally {
      if (!task.signal.aborted) setOpening('')
    }
  }
  return {
    ...matched,
    pending,
    issues,
    expanded,
    toggle,
    loadingMore,
    opening,
    entry,
    more,
    open,
    failure,
    retry: async () => {
      if (document.activeElement?.closest('.hit-failure'))
        document.getElementById('group-personal')?.focus({ preventScroll: true })
      retry((n) => n + 1)
      await reload()
    },
  }
}
export type SearchState = ReturnType<typeof useDocumentSearch>

export function SearchStatus({ search }: { search: SearchState }) {
  const { pending, issues } = search
  if (!pending && !issues.length) return null
  return (
    <div className="document-status" role="status">
      {pending && <span>正在查找包内文档…</span>}
      {!!issues.length && (
        <details>
          <summary>部分文档未检索 · {issues.length} 处</summary>
          {issues.map(({ path, reason }, i) => (
            <p key={i}>
              {path} · {reason}
            </p>
          ))}
        </details>
      )}
      {!!issues.length && (
        <button className="link" onClick={search.retry}>
          <RotateCcw />
          重新检索
        </button>
      )}
    </div>
  )
}

function RetryHit({ search }: { search: SearchState }) {
  const message = search.failure?.message
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (message && ref.current?.previousElementSibling === document.activeElement)
      ref.current?.scrollIntoView({ block: 'nearest' })
  }, [message])
  if (!message) return null
  return (
    <div className="hit-failure" role="alert" ref={ref}>
      <span>{message}</span>
      <button className="link" onClick={search.retry}>
        <RotateCcw />
        重新检索
      </button>
    </div>
  )
}

function EntryMatches({
  note,
  words,
  search,
}: {
  note: Note
  words: string[]
  search: SearchState
}) {
  const group = 'entry:' + note.path
  const expanded = search.expanded.has(group)
  const { positions, more } = useMemo(() => {
    // Mask internal annotations without shifting any source coordinates.
    const text = note.content.replace(/^<!-- playbook:v1 .* -->\r?$/gm, (s) => ' '.repeat(s.length))
    const positions: Position[] = []
    let more: number | undefined
    do {
      const page = excerpts(words, '.md', text, false, more)
      if (!page) break
      positions.push(...page.positions.filter((p) => p.offset >= 0))
      more = page.more
    } while (more !== undefined && search.expanded.has(group + ':' + more))
    return { positions, more }
  }, [note.content, words.join(' '), search.expanded])
  const failed = search.failure?.key === note.path
  if (!positions.length && !failed) return null
  return (
    <div className="doc-hits entry-hits">
      {(expanded ? positions : positions.slice(0, 1)).map((p) => {
        const key = JSON.stringify([note.path, note.revision, p.offset])
        return (
          <button
            className="entry-spot"
            data-hit={key}
            key={key}
            aria-busy={search.opening === key}
            onClick={() => void search.entry(note, p, key)}
          >
            <span>正文 · 第 {p.line} 行</span>
            <span>
              <Highlight text={p.snippet} words={words} />
            </span>
          </button>
        )
      })}
      {positions.length > 1 && (
        <div className="doc-expand">
          <button className="link" aria-expanded={expanded} onClick={() => search.toggle(group)}>
            <ChevronDown />
            {expanded ? '收起正文命中' : '展开正文命中'} · {positions.length}
            {more ? '+' : ''} 处
          </button>
          {expanded && more !== undefined && (
            <button className="link" onClick={() => search.toggle(group + ':' + more)}>
              更多正文位置
            </button>
          )}
        </div>
      )}
      {failed && <RetryHit search={search} />}
    </div>
  )
}
export function DocumentMatches({
  note,
  words,
  search,
}: {
  note: Note
  words: string[]
  search?: SearchState
}) {
  if (!words.length || !search) return null
  return (
    <>
      <EntryMatches note={note} words={words} search={search} />
      <AttachmentMatches note={note} words={words} search={search} />
    </>
  )
}

function AttachmentMatches({
  note,
  words,
  search,
}: {
  note: Note
  words: string[]
  search?: SearchState
}) {
  const docs = search?.hits.get(note.path)
  if (!docs?.length || !search) return null
  const expanded = search.expanded.has(note.path)
  const locations = docs
    .flatMap((doc) => doc.positions.map((p) => ({ doc, p })))
    .sort((a, b) => Number(!!b.p.title) - Number(!!a.p.title))
  const extra = locations.length > 1 || docs.some((d) => d.more)
  return (
    <div className="doc-hits" role="group" aria-label={note.info.title + ' · 包内文档'}>
      {(expanded ? locations : locations.slice(0, 1)).map(({ doc, p }) => {
        const id = hitKey(doc, p)
        return (
          <Fragment key={id}>
            <button
              className="doc-hit"
              data-hit={id}
              aria-busy={id === search.opening}
              onClick={() => void search.open(note, doc, p)}
            >
              <FileText />
              <span>
                <span className="doc-location">
                  <b>
                    <Highlight text={doc.file} words={words} />
                  </b>
                  {p.section && (
                    <span>
                      <Highlight text={p.section} words={words} />
                    </span>
                  )}
                  <small>
                    {id === search.opening
                      ? '核对中…'
                      : p.line
                        ? '第 ' + p.line + ' 行'
                        : '打开文件'}
                  </small>
                </span>
                {p.snippet && (
                  <span className="doc-excerpt">
                    <Highlight text={p.snippet} words={words} />
                  </span>
                )}
              </span>
              <ChevronRight />
            </button>
            {search.failure?.key === id && <RetryHit search={search} />}
          </Fragment>
        )
      })}
      {extra && (
        <div className="doc-expand">
          <button
            className="link"
            onClick={() => search.toggle(note.path)}
            aria-expanded={expanded}
          >
            <ChevronDown />
            {expanded ? '收起命中' : '展开更多命中'} · {docs.length} 份文档
          </button>
          {expanded &&
            docs
              .filter((d) => d.more)
              .map((doc) => (
                <Fragment key={doc.file}>
                  <button
                    className="link"
                    disabled={!!search.loadingMore || search.pending}
                    onClick={() => void search.more(doc)}
                  >
                    {search.loadingMore === doc.documentVersion
                      ? '查找中…'
                      : '继续查看 · ' + doc.file}
                  </button>
                  {search.failure?.key === doc.documentVersion && <RetryHit search={search} />}
                </Fragment>
              ))}
        </div>
      )}
    </div>
  )
}
