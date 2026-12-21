import { parentPort, workerData } from 'node:worker_threads'
import { dirname, join } from 'node:path'
import { hash, stat, fileIdentity } from './files.mjs'
import { inventory } from './trees.mjs'
import { conflict, message } from './operations.mjs'
import { pluginLibrary } from './plugin-library.mjs'
import { skillCollection } from './skill-collection.mjs'
import { skillHeader } from './skill-header.mjs'
import {
  hasShebang,
  isDocument,
  readDocument,
  previewText,
  maxTextBytes,
} from './skill-documents.mjs'
import { terms, entryRank, literalText } from '../shared/keywords.mjs'
import { visibleBody } from '../shared/markdown.mjs'
import { excerpts } from '../shared/excerpts.mjs'

const { root, source, query, category, cursor, cancelled } = workerData
const plugins = source === 'plugins'
const words = terms(query)
const expired = '内容已变化，请重新检索'
const stopped = () => Atomics.load(cancelled, 0)
const sizeOf = (value) => Buffer.byteLength(JSON.stringify(value))

// Keep an invalid member in the directory map as a boundary. Its files must
// never become public documentation or belong to a neighbouring member.
function units(row, files) {
  if (!plugins) return [{ title: row.name, entry: 'SKILL.md', files: files.filter(isDocument) }]
  const parent = {
    title: row.name,
    entry: '',
    readme: files.find((f) => /^readme\.md$/i.test(f)),
    files: [],
  }
  const dirs = new Map()
  for (const s of row.skills)
    dirs.set(
      dirname(s.path),
      s.error || !isDocument(s.path) ? null : { title: s.name, entry: s.path, files: [] },
    )
  for (const file of files) {
    if (!isDocument(file) || file === parent.readme) continue
    let dir = dirname(file)
    while (dir !== '.' && !dirs.has(dir)) dir = dirname(dir)
    const owner = dir === '.' ? parent : dirs.get(dir)
    if (owner && file !== owner.entry) owner.files.push(file)
  }
  return [parent, ...Array.from(dirs.values()).filter(Boolean)]
}

// Descriptions can be folded or quoted in YAML. Only supply a source
// offset when the literal term can be located in that field.
function descriptionPosition(header, word) {
  const field = /^description[ \t]*:[ \t]*/m.exec(header)
  if (!field) return
  const start = field.index + field[0].length
  const raw = header.slice(start).split(/\r?\n(?=\S)/, 1)[0]
  const match = literalText(raw).next([word.toLowerCase()])
  if (match) return { offset: start + match.start, length: match.end - match.start }
}

function attributeEvidence(fields, header) {
  const result = []
  for (const [label, value] of Object.entries(fields)) {
    const hit = literalText(value).next(words)
    if (!hit) continue
    const left = Math.max(0, hit.start - 32),
      right = hit.end + 52
    const snippet = (left ? '…' : '') + value.slice(left, right) + (right < value.length ? '…' : '')
    const position =
      label === '描述' && header
        ? descriptionPosition(header, value.slice(hit.start, hit.end))
        : undefined
    result.push({ label, snippet, position })
  }
  return result
}

function describe(row, unit, description, body) {
  const common = {
    来源: plugins ? row.source : row.owner + '/' + row.repo,
    路径: row.path,
    提交: row.commit,
    标签: row.tags.join(' '),
    备注: row.note,
  }
  const attributes = !plugins
    ? common
    : unit.entry
      ? { 路径: unit.entry }
      : {
          ...common,
          版本: row.version,
          能力: row.capabilities.join(' '),
          格式: row.formats.join(' '),
          分类: row.category,
        }
  const rank = entryRank(words, unit.title, description, [...Object.values(attributes), body])
  return { ...rank, attributes: { 描述: description, ...attributes } }
}

function inspectFiles(data, problem) {
  const { pack, tree } = data
  const listing = inventory(pack)
  const entries = new Map(listing.entries.filter((e) => e.type === 'file').map((e) => [e.path, e]))
  const digests = new Map(tree.entries.map((e) => [e.path, e.hash]))
  const meta = plugins ? data.dir : dirname(data.root)
  const state = () =>
    ['source.json', 'notes.json'].map((name) => fileIdentity(stat(join(meta, name)))).join('/')
  const before = state()
  function read(file) {
    const entry = entries.get(file)
    conflict(entry, expired)
    if (entry.exec) return
    if (entry.size > maxTextBytes) return problem(file + ' · 超过 8 MiB')
    const bytes = readDocument(pack, entry)
    conflict(hash(bytes) === digests.get(file), expired)
    const parsed = previewText(file, bytes)
    if (parsed.reason) return problem(file + ' · ' + parsed.reason)
    if (!hasShebang(parsed.text)) return parsed
  }
  return {
    files: [...entries.keys()],
    read,
    verify() {
      conflict(state() === before && inventory(pack).version === listing.version, expired)
    },
  }
}

function scan() {
  const library = plugins ? pluginLibrary(root, { home: root }) : skillCollection(root)
  const catalog = library.catalog().sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const catalogId = hash(JSON.stringify(catalog))
  if (cursor) conflict(cursor.catalogId === catalogId, expired)
  const items = [],
    issues = [],
    page = { items, issues }
  let budget = 96,
    bytes = 0
  const full = () => budget <= 0 || bytes >= 256 * 1024
  const detail = cursor?.offset !== undefined
  for (let i = cursor?.i ?? 0; i < catalog.length; i++) {
    if (stopped()) return
    if (full()) {
      page.next = { catalogId, i }
      break
    }
    const { id, error } = catalog[i]
    const resume = cursor?.i === i ? cursor : undefined
    const prior = items.length
    const problem = (reason) => {
      issues.push(id.slice(0, 12) + ' · ' + reason)
      bytes += sizeOf(reason)
    }
    budget--
    if (error) {
      problem(error)
      continue
    }
    try {
      const data = plugins ? library.load(id) : library.local(id)
      const { stamp } = data
      if (resume?.stamp) conflict(resume.stamp === stamp, expired)
      const row = plugins ? data.row : data.info
      if (category && row.category !== category) continue
      const { files, read, verify } = inspectFiles(data, problem)
      const groups = units(row, files)
      const snapshot = {
        id,
        key: plugins ? row.key : id,
        name: row.name,
        source: plugins ? row.source : row.owner + '/' + row.repo,
        path: row.path,
        version: row.version,
        commit: row.commit,
        saved: row.saved,
        stamp,
      }
      for (let u = resume?.u ?? 0; u < groups.length; u++) {
        if (stopped()) return
        const pos = { catalogId, i, stamp, u }
        if (full()) {
          page.next = pos
          break
        }
        const unit = groups[u],
          { entry, title } = unit
        const at = resume?.u === u ? resume : undefined
        const main = entry || unit.readme
        const input = main ? read(main) : undefined
        if (entry && !input) continue
        budget--
        const description = entry ? skillHeader(input.text, title, '') : data.description
        const body = input ? visibleBody(input.text) : ''
        const { tier, score, missing, attributes } = describe(row, unit, description, body)
        const evidence = []
        let matched = !missing.length
        const add = (file, parsed, j, label) => {
          const result = excerpts(
            words,
            file,
            parsed.text,
            parsed.markdown,
            detail ? cursor.offset : 0,
          )
          if (!result || (j >= 0 && !missing.every((n) => result.matched.includes(n)))) return
          if (j >= 0) matched = true
          const record = { file, label, positions: result.positions }
          if (result.more !== undefined) record.more = { ...pos, j, offset: result.more }
          evidence.push(record)
          bytes += sizeOf(record)
        }
        if (!detail || at.j === -1) {
          if (input) add(main, input, -1, '正文')
        }
        if (!detail || at.j >= 0) {
          for (let j = at?.j ?? 0; j < unit.files.length; j++) {
            if (stopped()) return
            // Always advance at least one document on a fresh page.
            if (full() && j > (at?.j ?? 0)) {
              page.next = { ...pos, j }
              break
            }
            const file = unit.files[j]
            budget--
            const parsed = read(file)
            if (parsed) add(file, parsed, j, '附件')
            if (detail) break
          }
        }
        if (detail) conflict(evidence.length === 1, expired)
        if (matched || detail) {
          if (!detail) {
            const header = entry ? input.text.slice(0, input.text.length - body.length) : undefined
            const fields = attributeEvidence(attributes, header)
            evidence.unshift(...fields)
            bytes += sizeOf(fields)
          }
          const hit = {
            ...snapshot,
            title,
            entry,
            tier,
            score,
            description: description.slice(0, 300),
            evidence,
          }
          items.push(hit)
          bytes += sizeOf({ ...hit, evidence: [] })
        }
        if (page.next || detail) break
      }
      verify()
    } catch (e) {
      if (resume?.stamp) throw e
      items.length = prior
      delete page.next
      problem(message(e))
    }
    if (page.next || detail) break
  }
  return page
}

try {
  const page = scan()
  if (page) parentPort.postMessage(page)
} catch (e) {
  parentPort.postMessage({ error: message(e), status: e.status || 409 })
}
