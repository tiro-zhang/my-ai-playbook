import { unique, visibleBody } from './markdown.mjs'

export const terms = (query) => unique(query.toLowerCase().split(/\s+/))

// String offsets refer to UTF-16 units in the original, not the lowercased copy.
// Most inputs have an identity mapping. A case expansion (e.g. İ) needs an offset correction.
export function literalText(text) {
  const value = text.toLowerCase()
  function offset(index, end = false) {
    if (value.length === text.length) return index
    let source = 0,
      folded = 0
    for (const char of text) {
      if (folded >= index) break
      folded += char.toLowerCase().length
      if (!end && folded > index) break
      source += char.length
    }
    return source
  }
  function next(words, start = 0) {
    const from = value.length === text.length ? start : text.slice(0, start).toLowerCase().length
    let first = -1,
      length = 0
    for (const word of words) {
      if (!word) continue
      const index = value.indexOf(word, from)
      if (index >= 0 && (first < 0 || index < first || (index === first && word.length > length))) {
        first = index
        length = word.length
      }
    }
    if (first < 0) return
    const at = offset(first)
    return { start: at, end: Math.max(at + 1, offset(first + length, true)) }
  }
  return { value, next }
}

const lower = (s) => s.toLowerCase()
const body = (n) => visibleBody(n.content).replace(/^<!-- playbook:v1 .* -->\r?$/m, '')
export function searchable(n) {
  return {
    标题: n.info.title,
    路径: n.path,
    场景: n.info.scenes.join(' '),
    工具: n.info.tools.join(' '),
    标签: n.info.tags.join(' '),
    描述: n.info.description || '',
    正文: body(n),
  }
}

// Rank by the first set of fields that covers every term. A single document
// must supply all missing terms; repeats never change the score.
export function entryRank(words, title, description, attributes) {
  const name = lower(title)
  const detail = lower(description)
  const rest = attributes.map(lower)
  const score = words.filter((w) => name.includes(w)).length
  const missing = []
  let tier = 0
  words.forEach((w, i) => {
    if (name.includes(w) || detail.includes(w)) return
    tier = 1
    if (!rest.some((field) => field.includes(w))) missing.push(i)
  })
  return { tier: missing.length ? 2 : tier, score, missing }
}

export function matchCandidates(scope, { page, query }, history, documents = []) {
  const words = terms(query)
  const grouped = new Map()
  for (const doc of documents) {
    if (!grouped.has(doc.path)) grouped.set(doc.path, [])
    grouped.get(doc.path).push(doc)
  }
  const hits = new Map()
  const results = scope.flatMap((n) => {
    if (!words.length) return [{ n, tier: 0, score: 0 }]
    const { 标题, 描述, ...rest } = searchable(n)
    const { tier, score, missing } = entryRank(words, 标题, 描述, Object.values(rest))
    // Only one attachment may supply the terms missing from this entry.
    const files = grouped
      .get(n.path)
      ?.filter((doc) => missing.every((i) => doc.matched.includes(i)))
    if (files?.length) hits.set(n.path, files)
    else if (missing.length) return []
    return [{ n, score, tier }]
  })
  return {
    hits,
    results: results
      .sort((a, b) =>
        page === 'history' && !words.length
          ? history.indexOf(a.n.path) - history.indexOf(b.n.path)
          : a.tier - b.tier ||
            b.score - a.score ||
            b.n.updated - a.n.updated ||
            (a.n.path < b.n.path ? -1 : 1),
      )
      .map((x) => x.n),
  }
}
