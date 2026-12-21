import { matchesScene } from '../shared/scenes.mjs'
import { literalText, terms, searchable, matchCandidates } from '../shared/keywords.mjs'
export { terms, matchCandidates }
import { kind, types, labels, type Note } from './model'
import type { Actions } from './Dashboard'
import { groupOf, isMaterial } from '../shared/materials.mjs'
export const dimensions = { category: '类型', group: '分类', ...labels, state: '状态' }
export type Dimension = keyof typeof dimensions
type Filters = Partial<Record<Dimension, string[]>>
export type Scope = {
  source?: 'all' | 'personal' | 'plugins' | 'collection'
  unfolded?: string[]
  page: string
  query: string
  filters: Filters
  unassigned?: boolean
}
export const initial = (page: string, state?: string): Scope => ({
  page,
  query: '',
  filters: state ? { state: [state] } : {},
})
export const keys = Object.keys(dimensions) as Dimension[]
const lower = (s: string) => s.toLowerCase()
export function classify(n: Note, organized: Set<string>) {
  return kind(n) === 'inbox' ? (organized.has(n.path) ? '已整理' : '待整理') : n.info.state
}
export function candidates(
  notes: Note[],
  { page, filters, unassigned }: Scope,
  actions: Actions,
  history: string[],
) {
  const scope = notes.filter((n) => {
    if (page === 'all') return kind(n) !== 'inbox'
    if (page === 'favorites') return actions.favorites.includes(n.path)
    if (page === 'history') return history.includes(n.path)
    return page === 'home' || page === 'recent' || page === 'search' || kind(n) === page
  })
  return scope.filter((n) => {
    if (!matchesScene(n, filters.scenes, unassigned)) return false
    const values = {
      ...n.info,
      category: [types[kind(n)].name],
      group: isMaterial(kind(n)) ? [groupOf(n.path)] : [],
      state: [classify(n, actions.organized)],
    }
    return keys.every(
      (key) =>
        key === 'scenes' ||
        !filters[key]?.length ||
        filters[key]!.some((x) => values[key].map(lower).includes(lower(x))),
    )
  })
}

export function matchNotes(notes: Note[], scope: Scope, actions: Actions, history: string[]) {
  return matchCandidates(candidates(notes, scope, actions, history), scope, history).results
}

export function Highlight({ text, words }: { text: string; words: string[] }) {
  if (!words.length) return <>{text}</>
  const value = literalText(text)
  const chunks = []
  let start = 0
  while (start < text.length) {
    const hit = value.next(words, start)
    if (!hit) break
    chunks.push(
      text.slice(start, hit.start),
      <mark key={hit.start}>{text.slice(hit.start, hit.end)}</mark>,
    )
    start = hit.end
  }
  return (
    <>
      {chunks}
      {text.slice(start)}
    </>
  )
}
export function Matches({ note, words }: { note: Note; words: string[] }) {
  const fields = searchable(note)
  // Explain each word once. Prefer metadata over repeated headings and Markdown source.
  const uncovered = new Set(words.filter((w) => !lower(fields.标题).includes(w)))
  const lines = (['描述', '工具', '标签', '场景', '路径'] as const).flatMap((label) => {
    const text = fields[label].replace(/\s+/g, ' ').trim()
    const hits = [...uncovered].filter((w) => lower(text).includes(w))
    for (const word of hits) uncovered.delete(word)
    const at = hits
      .map((w) => lower(text).indexOf(w))
      .filter((i) => i >= 0)
      .sort((a, b) => a - b)[0]
    if (at === undefined) return []
    const start = Math.max(0, at - 22)
    const snippet =
      (start ? '…' : '') + text.slice(start, at + 65) + (at + 65 < text.length ? '…' : '')
    return [
      <small key={label}>
        {label} · <Highlight text={snippet} words={words} />
      </small>,
    ]
  })
  return lines.length ? <span className="matches">{lines}</span> : null
}
