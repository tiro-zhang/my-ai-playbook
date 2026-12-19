import { parentPort, workerData } from 'node:worker_threads'
import { join } from 'node:path'
import { library } from './library.mjs'
import { hash, stat, fileIdentity } from './files.mjs'
import { conflict, message } from './operations.mjs'
import { directory, inventory, uniqueName } from './trees.mjs'
import {
  documentVersion,
  isDocument,
  maxTextBytes,
  previewText,
  readDocument,
} from './skill-documents.mjs'
import { documentSections, visibleBody } from '../shared/markdown.mjs'
import { literalText, terms } from '../shared/keywords.mjs'

const { root, query, items, cursor, cancelled } = workerData
const db = library(root)
const words = terms(query)
const expired = '文件已变化，请重新检索'

function breaks(text, start, end) {
  let line = 0
  for (let i = start; i < end; i++)
    if (text[i] === '\n' || (text[i] === '\r' && text[i + 1] !== '\n')) line++
  return line
}

function excerpts(file, text, markdown, start) {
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
      section: section?.label,
      title: !!section && offset < section.end,
      snippet,
    })
  }
  if (!positions.length && !start) positions.push({ offset: -1, length: 0, line: 0, snippet: '' })
  return { matched, positions }
}

function scan() {
  const documents = [],
    issues = []
  const page = { documents, issues }
  let remaining = 32
  let bytes = 0
  for (let i = cursor?.item ?? 0; i < items.length; i++) {
    if (Atomics.load(cancelled, 0)) return
    const ref = items[i]
    const resume = cursor?.item === i ? cursor : undefined
    const { path } = ref
    const prior = documents.length
    try {
      const [, slug] = path.split('/')
      uniqueName(root, 'skills', 409)
      const skills = directory(root, ['skills'])
      uniqueName(skills, slug, 409)
      const dir = join(skills, slug)
      const dirIdentity = fileIdentity(stat(dir))
      const { entries, version } = inventory(dir)
      if (resume) conflict(resume.version === version, expired)
      const entry = entries.find((x) => x.path === 'SKILL.md' && x.type === 'file')
      conflict(entry, expired)
      if (Atomics.load(cancelled, 0)) return
      const digest = hash(readDocument(dir, entry))
      conflict(db.revisionFor(path, digest) === ref.revision, expired)
      const files = entries.filter((e) => e.type === 'file' && isDocument(e.path) && !e.exec)
      for (let j = resume?.index ?? 0; j < files.length; j++) {
        if (Atomics.load(cancelled, 0)) return
        if (remaining-- <= 0 || bytes >= 256 * 1024) {
          page.next = { item: i, index: j, version }
          break
        }
        const candidate = files[j]
        const file = candidate.path
        try {
          if (candidate.size > maxTextBytes) {
            issues.push({ path, reason: file + ' · 超过 8 MiB' })
            continue
          }
          const data = readDocument(dir, candidate)
          const parsed = previewText(file, data)
          if (parsed.reason) {
            issues.push({ path, reason: file + ' · ' + parsed.reason })
            continue
          }
          if (parsed.text.startsWith('#!')) continue
          const hits = excerpts(file, parsed.text, parsed.markdown, resume?.offset)
          if (!hits) continue
          const key = documentVersion(dir, ref, file, hash(data))
          conflict(candidate.identity === fileIdentity(stat(join(dir, file))), expired)
          if (resume?.documentVersion) conflict(key === resume.documentVersion, expired)
          const doc = { path, file, documentVersion: key, ...hits }
          if (hits.more !== undefined)
            doc.more = { item: i, index: j, version, documentVersion: key, offset: hits.more }
          documents.push(doc)
          bytes += Buffer.byteLength(JSON.stringify(doc))
        } catch (error) {
          if (resume?.documentVersion) throw error
          issues.push({ path, reason: file + ' · ' + message(error) })
        }
        if (resume?.documentVersion) break
      }
      conflict(
        dirIdentity === fileIdentity(stat(directory(root, ['skills', slug]))) &&
          entry.identity === fileIdentity(stat(join(dir, 'SKILL.md'))) &&
          db.revisionFor(path, digest) === ref.revision,
        expired,
      )
    } catch (error) {
      if (resume) throw error
      documents.length = prior
      delete page.next
      issues.push({ path, reason: message(error) })
    }
    if (resume?.documentVersion) {
      conflict(documents.length === 1, expired)
      break
    }
    if (page.next) break
  }
  return page
}

try {
  const page = scan()
  if (page) parentPort.postMessage(page)
} catch (error) {
  parentPort.postMessage({ error: message(error), status: error.status || 409 })
}
