import { fromMarkdown } from 'mdast-util-from-markdown'
import { areas } from './materials.mjs'

export const facets = ['scenes', 'tools', 'tags']
export function unique(values) {
  const seen = new Set()
  return values
    .map((v) => v.trim())
    .filter((v) => {
      const key = v.toLowerCase()
      if (!key || seen.has(key)) return false
      seen.add(key)
      return true
    })
}

export function relative(from, to) {
  return (
    '../'.repeat(from.split('/').length - 1) +
    to
      .split('/')
      .map((x) => encodeURIComponent(x).replaceAll('(', '%28').replaceAll(')', '%29'))
      .join('/')
  )
}
export function destination(path, href) {
  if (!href || /^([a-z][\w+.-]*:|\/)/i.test(href)) return ''
  const parts = path.split('/')
  const raw = href.split(/[?#]/)[0]
  if (!raw) return path
  parts.pop()
  try {
    for (const seg of raw.split('/')) {
      const x = decodeURIComponent(seg)
      if (!x || x === '.') continue
      if (x === '..') {
        if (!parts.length) return ''
        parts.pop()
      } else if (/[\\/\0]/.test(x)) return ''
      else parts.push(x)
    }
    return parts.join('/')
  } catch {
    return ''
  }
}

const head = /^(?:\uFEFF)?---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/
const marker = /^<!-- playbook-status: (待验证|已验证|需复查) -->[ \t]*$/
const row = /^([^\r\n]*?·[ \t　]*)(待验证|已验证|需复查)(?=[ \t　]*·[ \t　]*最近验证)/
const sourceText = (node) =>
  node.children ? node.children.map(sourceText).join('') : node.value || node.alt || ''
export function slug(label) {
  return label.trim().toLowerCase().replace(/\s+/g, '-')
}
function split(text) {
  const header = text.match(head)?.[0] || (text.startsWith('\uFEFF') ? '\uFEFF' : '')
  const body = text.slice(header.length)
  const nodes = fromMarkdown(body).children
  const raw = (n) => body.slice(n.position.start.offset, n.position.end.offset)
  return { header, body, nodes, raw }
}
// Move only literal Markdown destinations in a copy. Code examples and prose stay byte-for-byte intact.
export function relocateLinks(text, from, to) {
  if (from === to || !text) return text
  const { header, body, nodes, raw } = split(text)
  const edits = []
  function visit(node) {
    node.children?.forEach(visit)
    if (!['image', 'link', 'definition'].includes(node.type) || !node.url) return
    const url = node.url
    if (url.startsWith('draft-image/')) return
    const target = destination(from, url)
    if (!target.includes('/') || ![...areas, 'assets'].includes(target.split('/')[0])) return
    const src = raw(node)
    const prefix = node.type === 'definition' ? /\]:\s*<?/g : /\]\(\s*<?/g
    // Ignore delimiters in nested links, alt text or examples that do not open this destination.
    const lastChild = node.children?.at(-1)?.position.end.offset ?? node.position.start.offset
    prefix.lastIndex = lastChild - node.position.start.offset
    while (prefix.exec(src)) {
      const index = prefix.lastIndex
      if (!src.startsWith(url, index) || !/^[>\s)]|^$/.test(src.slice(index + url.length))) continue
      const suffix = url.match(/[?#].*$/)?.[0] || ''
      edits.push([node.position.start.offset + index, url.length, relative(to, target) + suffix])
      break
    }
  }
  nodes.forEach(visit)
  let result = body
  for (const [at, len, value] of edits.sort((a, b) => b[0] - a[0]))
    result = result.slice(0, at) + value + result.slice(at + len)
  return header + result
}
function declaration(doc) {
  const marked = doc.nodes.filter((n) => n.type === 'html' && /^<!--\s*playbook:/i.test(n.value))
  if (!marked.length) return { fields: {} }
  try {
    const node = marked[0]
    if (marked.length !== 1 || node !== doc.nodes[0]) throw Error()
    const match = doc.raw(node).match(/^<!-- playbook:v1 (.+) -->[ \t]*$/)
    if (!match) throw Error()
    const fields = JSON.parse(match[1])
    if (!fields || Array.isArray(fields) || typeof fields !== 'object') throw Error()
    for (const f of facets)
      if (
        f in fields &&
        !(Array.isArray(fields[f]) && fields[f].every((x) => typeof x === 'string'))
      )
        throw Error()
    return { fields, node }
  } catch {
    return { fields: {}, warning: '分类声明重复、位置错误或格式不支持，请在源码中修正。' }
  }
}
function stateSpans({ nodes, raw }) {
  const stamps = [],
    rows = []
  for (const n of nodes) {
    const value = raw(n)
    const stamp = n.type === 'html' && value.match(marker)
    const line = n.type === 'paragraph' && value.match(row)
    if (stamp || line) {
      const offset = n.position.start.offset + (stamp ? value.indexOf(stamp[1]) : line[1].length)
      const state = stamp ? stamp[1] : line[2]
      ;(stamp ? stamps : rows).push({ offset, state })
    }
  }
  return [...stamps, ...rows]
}
export function setState(text, state) {
  const doc = split(text)
  const spans = stateSpans(doc)
  const nl = text.includes('\r\n') ? '\r\n' : '\n'
  if (!spans.length) {
    const stamp = '<!-- playbook-status: ' + state + ' -->'
    // An unfinished Markdown fence or HTML block may swallow an appended status.
    if (doc.header.includes('---')) {
      const { node } = declaration(doc)
      const at = node?.position.end.offset ?? 0
      const before = doc.header + doc.body.slice(0, at)
      const after = doc.body.slice(at)
      return (
        before +
        (before.endsWith('\n') ? '' : nl) +
        stamp +
        (/^\r?\n/.test(after) && node ? '' : nl) +
        after
      )
    }
    return text + nl + nl + stamp + nl
  }
  let s = doc.body
  for (const { offset, state: old } of spans.sort((a, b) => b.offset - a.offset)) {
    s = s.slice(0, offset) + state + s.slice(offset + old.length)
  }
  return doc.header + s
}
export function setFields(text, update) {
  const doc = split(text)
  const { fields, node, warning } = declaration(doc)
  if (warning) throw Error(warning)
  for (const key of facets) if (update[key]) fields[key] = unique(update[key])
  const line =
    '<!-- playbook:v1 ' + JSON.stringify(fields).replaceAll('--', '\\u002d\\u002d') + ' -->'
  const nl = text.includes('\r\n') ? '\r\n' : '\n'
  if (!node) {
    const separator = doc.header.endsWith('---') || /---[ \t]+$/.test(doc.header) ? nl : ''
    return doc.header + separator + line + nl + doc.body
  }
  return (
    doc.header +
    doc.body.slice(0, node.position.start.offset) +
    line +
    doc.body.slice(node.position.end.offset)
  )
}

export function inspect(path, text) {
  const doc = split(text)
  const { header, body, nodes, raw } = doc
  const { fields, warning } = declaration(doc)
  const [kind, folder, ...rest] = path.split('/')
  const dir = rest.length ? [folder] : []
  const sources = [],
    headings = [],
    seen = new Set()
  let firstBlock,
    preferred,
    inPrompt = false,
    mainTitle
  for (const n of nodes) {
    if (n.type === 'heading') {
      const label = sourceText(n)
      if (n.depth === 1 && !mainTitle) mainTitle = label
      if (inPrompt && n.depth <= inPrompt) inPrompt = false
      if (label === '可直接复制的提示词') inPrompt = n.depth
      const base = slug(label) || 'section'
      let anchor = base,
        i = 1
      while (seen.has(anchor)) anchor = base + '-' + i++
      seen.add(anchor)
      headings.push({ label, anchor, level: n.depth })
    }
    if (kind === 'prompts' && n.type === 'code' && raw(n).startsWith('```')) {
      firstBlock ??= n.value
      if (inPrompt) preferred ??= n.value
    }
    if (kind !== 'inbox' && n.type === 'paragraph' && n.children.length === 1) {
      const link = n.children[0]
      if (link.type === 'link' && sourceText(link) === '收件箱原文') {
        const dest = destination(path, link.url)
        if (dest.startsWith('inbox/') && dest.endsWith('.md')) sources.push(dest)
      }
    }
  }
  const info = header.match(/^description:[ \t]*(.+)$/m)?.[1]?.trim()
  const blocks = nodes.filter((n) => n.type !== 'html' && n.type !== 'heading' && !row.test(raw(n)))
  // Keep a one-line introduction separate from the reusable code and checklist that follow it.
  const lead = blocks[0]
  const plain =
    lead?.type === 'paragraph'
      ? sourceText(lead)
      : lead?.type === 'list'
        ? lead.children.map((item) => sourceText(item).replace(/^\[[ xX]\]\s+/, '')).join(' · ')
        : blocks.map(sourceText).join(' ')
  return {
    title: mainTitle || (kind === 'skills' ? folder : path.split('/').at(-1).replace(/\.md$/, '')),
    scenes: unique(fields.scenes ?? (['prompts', 'sop'].includes(kind) ? dir : [])),
    tools: unique(fields.tools ?? (kind === 'tools' ? dir : [])),
    tags: unique(fields.tags ?? []),
    warning,
    sources: [...new Set(sources)],
    headings,
    state: stateSpans(doc)[0]?.state || '待验证',
    description: info,
    prompt: preferred ?? firstBlock,
    summary: plain.replace(/\s+/g, ' ').trim().slice(0, 200),
  }
}
export function visibleBody(text) {
  return text.replace(head, '')
}

// Keep offsets in the original file, even with front matter, a BOM, or CRLF.
export function documentSections(text) {
  const { nodes, header } = split(text)
  return nodes
    .filter((node) => node.type === 'heading')
    .map((node) => ({
      start: header.length + node.position.start.offset,
      end: header.length + node.position.end.offset,
      label: sourceText(node).slice(0, 100),
    }))
}

// Only top-level management comments are ours. A fenced example is user content.
export function skillText(text) {
  const doc = split(text)
  const { node, warning } = declaration(doc)
  if (warning) throw Error(warning)
  const stamps = doc.nodes.filter(
    (n) => n.type === 'html' && /^<!--\s*playbook-status\b/i.test(n.value),
  )
  const stamp = stamps[0]
  if (
    stamps.length > 1 ||
    (stamp &&
      (!marker.test(doc.raw(stamp)) ||
        (stamp !== doc.nodes.at(-1) && stamp !== doc.nodes[node ? 1 : 0])))
  )
    throw Error('验证声明重复、位置错误或格式不支持，请核对入口。')

  const nl = text.includes('\r\n') ? '\r\n' : '\n'
  let plain = doc.body
  for (const item of [stamp, node]) {
    if (!item) continue
    let start = item.position.start.offset
    const end = item.position.end.offset
    const tail = plain.slice(end)
    // setState appends two line endings and a final comment line.
    if (item === stamp && tail === nl && plain.slice(0, start).endsWith(nl + nl))
      start -= 2 * nl.length
    plain = plain.slice(0, start) + tail.replace(/^\r?\n/, '')
  }
  return {
    header: doc.header,
    body: plain,
    classification: node && doc.raw(node),
    status: stamp && doc.raw(stamp),
    nl,
  }
}

export function transferText(source, original, exporting) {
  const src = skillText(source)
  if (exporting) return src.header + src.body
  if (!original) return source
  const prior = skillText(original)
  const classification = prior.classification ?? src.classification
  const status = prior.status ?? src.status
  if (!prior.classification && !prior.status) return source
  const nl = src.nl
  const prefix = [classification, status].filter(Boolean).join(nl)
  return src.header + (src.header.endsWith('\n') ? '' : nl) + prefix + nl + src.body
}

export function linkedPaths(path, text) {
  const targets = new Set()
  function walk(node) {
    if (node.type === 'link' || node.type === 'definition' || node.type === 'image') {
      const to = destination(path, node.url)
      if (to && to !== path) targets.add(to)
    }
    node.children?.forEach(walk)
  }
  split(text).nodes.forEach(walk)
  return [...targets]
}

// Only actual Markdown image destinations are eligible for promotion.
export function publishLinks(path, content, publish) {
  const { header, body, nodes, raw } = split(content)
  const patches = []
  const invalid = () => {
    throw Object.assign(new Error('请使用原始粘贴的图片语法，移除无效的暂存图引用。'), {
      status: 400,
    })
  }
  function visit(node) {
    if (node.url?.startsWith('draft-image/')) {
      // Only accept a literal inline image destination. Never replace a matching title or alt.
      if (node.type !== 'image') invalid()
      const src = raw(node)
      const marker = /\]\(\s*<?(?=draft-image\/)/g
      const matches = [...src.matchAll(marker)]
      if (matches.length !== 1) invalid()
      const at = matches[0].index + matches[0][0].length
      if (!src.startsWith(node.url, at)) invalid()
      patches.push([node.position.start.offset + at, node.url])
    }
    node.children?.forEach(visit)
  }
  nodes.forEach(visit)
  let result = body
  for (const [at, old] of patches.reverse()) {
    const value = relative(path, publish(old.slice(12)))
    result = result.slice(0, at) + value + result.slice(at + old.length)
  }
  return header + result
}

// Keep only destinations used in the rendered document. Unused definitions,
// inline examples and fenced samples are not links to check.
export function localReferences(path, text) {
  const { nodes, header } = split(text)
  const definitions = new Map(),
    references = []
  function visit(node) {
    if (node.type === 'definition' && !definitions.has(node.identifier))
      definitions.set(node.identifier, node.url)
    if (['link', 'image', 'linkReference', 'imageReference'].includes(node.type))
      references.push(node)
    node.children?.forEach(visit)
  }
  nodes.forEach(visit)
  const offset = header.split('\n').length - 1
  const result = []
  for (const node of references) {
    const href = node.url ?? definitions.get(node.identifier)
    if (!href || /^(?:#|\/\/|[a-z][\w.+-]*:)/i.test(href)) continue
    const target = destination(path, href)
    if (target === path) continue
    result.push({
      target,
      line: node.position.start.line + offset,
      image: node.type.startsWith('image'),
    })
  }
  return result
}
