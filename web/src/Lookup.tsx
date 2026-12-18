import { unique, visibleBody } from '../shared/markdown.mjs'
import { kind, types, labels, type Note } from './model'
import type { Actions } from './Dashboard'
import { groupOf, isMaterial } from '../shared/materials.mjs'
export const dimensions = { category: '类型', group: '分类', ...labels, state: '状态' }
export type Dimension = keyof typeof dimensions
type Filters = Partial<Record<Dimension, string[]>>
export type Scope = { page: string; query: string; filters: Filters }
export const initial = (page: string, state?: string): Scope => ({
  page,
  query: '',
  filters: state ? { state: [state] } : {},
})
export const keys = Object.keys(dimensions) as Dimension[]
export const terms = (query: string) => unique(query.toLowerCase().split(/\s+/))
const lower = (s: string) => s.toLowerCase()
export function classify(n: Note, organized: Set<string>) {
  return kind(n) === 'inbox' ? (organized.has(n.path) ? '已整理' : '待整理') : n.info.state
}
const body = (n: Note) => visibleBody(n.content).replace(/^<!-- playbook:v1 .* -->\r?$/m, '')
function searchable(n: Note) {
  return {
    标题: n.info.title,
    路径: n.path,
    场景: n.info.scenes.join(' '),
    工具: n.info.tools.join(' '),
    标签: n.info.tags.join(' '),
    正文: (n.info.description || '') + '\n' + body(n),
  }
}
export function matchNotes(
  notes: Note[],
  { page, query, filters }: Scope,
  actions: Actions,
  history: string[],
) {
  const words = terms(query)
  const scope = notes.filter((n) => {
    if (page === 'all') return kind(n) !== 'inbox'
    if (page === 'favorites') return actions.favorites.includes(n.path)
    if (page === 'history') return history.includes(n.path)
    return page === 'home' || page === 'recent' || page === 'search' || kind(n) === page
  })
  const results = scope.flatMap((n) => {
    const values = {
      ...n.info,
      category: [types[kind(n)].name],
      group: isMaterial(kind(n)) ? [groupOf(n.path)] : [],
      state: [classify(n, actions.organized)],
    }
    if (
      !keys.every(
        (key) =>
          !filters[key]?.length ||
          filters[key]!.some((x) => values[key].map(lower).includes(lower(x))),
      )
    )
      return []
    const fields = words.length ? Object.values(searchable(n)).map(lower) : []
    if (!words.every((word) => fields.some((f) => f.includes(word)))) return []
    return [{ n, score: words.filter((w) => lower(n.info.title).includes(w)).length }]
  })
  return results
    .sort((a, b) =>
      page === 'history' && !words.length
        ? history.indexOf(a.n.path) - history.indexOf(b.n.path)
        : b.score - a.score || b.n.updated - a.n.updated || (a.n.path < b.n.path ? -1 : 1),
    )
    .map((x) => x.n)
}

export function Highlight({ text, words }: { text: string; words: string[] }) {
  if (!words.length) return <>{text}</>
  const value = lower(text)
  const chunks = []
  let start = 0
  while (start < text.length) {
    const hit = words
      .map((w) => ({ index: value.indexOf(w, start), length: w.length }))
      .filter((x) => x.index >= 0)
      .sort((a, b) => a.index - b.index || b.length - a.length)[0]
    if (!hit) break
    chunks.push(
      text.slice(start, hit.index),
      <mark key={hit.index}>{text.slice(hit.index, hit.index + hit.length)}</mark>,
    )
    start = hit.index + hit.length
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
  const lines = (['工具', '标签', '场景', '正文', '路径'] as const).flatMap((label) => {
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
