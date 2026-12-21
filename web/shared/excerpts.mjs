import { documentSections, visibleBody } from './markdown.mjs'
import { literalText } from './keywords.mjs'

function breaks(text, start, end) {
  let line = 0
  for (let i = start; i < end; i++)
    if (text[i] === '\n' || (text[i] === '\r' && text[i + 1] !== '\n')) line++
  return line
}

export function excerpts(words, file, text, markdown, start = 0) {
  const md = /\.(?:md|markdown)$/i.test(file)
  const body = md ? visibleBody(text) : text
  const header = text.length - body.length
  const source = literalText(body)
  const name = file.toLowerCase()
  const bodyWords = words.filter((word) => source.value.includes(word))
  const matched = words.flatMap((w, i) => (name.includes(w) || bodyWords.includes(w) ? [i] : []))
  if (!matched.length) return
  const positions = []
  const sections =
    bodyWords.length && markdown && /^(?: {0,3}#|[=-])/m.test(body) ? documentSections(text) : []
  const headerLines = breaks(text, 0, header)
  const longest = Math.max(0, ...bodyWords.map((w) => w.length))
  let at = start || 0,
    previous = 0,
    bodyLine = 1
  while (bodyWords.length && at < body.length) {
    const hit = source.next(bodyWords, at)
    if (!hit) break
    // A window is a single destination. Keep distinct lines and sections reachable.
    if (positions.length === 6) return { matched, positions, more: hit.start }
    const { start: index, end } = hit
    const offset = header + index
    const section = sections.findLast((s) => s.start <= offset)
    bodyLine += breaks(body, previous, index)
    previous = index
    const left = Math.max(
      0,
      index - 32,
      body.lastIndexOf('\n', index) + 1,
      body.lastIndexOf('\r', index) + 1,
    )
    const cut = body.slice(end, end + 52).search(/[\r\n]/)
    at = Math.min(body.length, end + (cut < 0 ? 52 : cut))
    // Don't split a word at the right edge and then skip it in the next excerpt.
    if (cut < 0 && at < body.length && longest > 1) {
      const tail = literalText(body.slice(end, at + longest))
      let next = tail.next(bodyWords)
      while (next && end + next.start < at) {
        if (end + next.end > at) {
          at = end + next.start
          break
        }
        next = tail.next(bodyWords, next.end)
      }
    }
    const snippet =
      (left && !/[\r\n]/.test(body[left - 1]) ? '…' : '') +
      body.slice(left, at) +
      (at < body.length && !/[\r\n]/.test(body[at]) ? '…' : '')
    positions.push({
      offset,
      length: end - index,
      line: headerLines + bodyLine,
      bodyLine,
      section: section?.label.slice(0, 180),
      title: !!section && offset < section.end,
      snippet,
    })
  }
  if (!positions.length && !start) positions.push({ offset: -1, length: 0, line: 0, snippet: '' })
  return { matched, positions }
}
