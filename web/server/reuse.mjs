import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfmFromMarkdown } from 'mdast-util-gfm'
import { gfm } from 'micromark-extension-gfm'
import { visibleBody } from '../shared/markdown.mjs'
import { hash } from './files.mjs'
import { isMaterial } from '../shared/materials.mjs'

const extensions = { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] }
const stepTitle = /^(?:操作步骤|执行步骤|步骤清单|执行清单|步骤|操作流程|执行流程|流程|steps)$/i
const excerptTitle = /^(?:复用文本|可复用文本|可直接复制的提示词|提示词)$/
function plain(node) {
  if (node.type === 'html') return ''
  if (!node.children) return node.value || node.alt || ''
  return node.children.map(plain).join(['list', 'listItem'].includes(node.type) ? ' · ' : '')
}

// Only a unique, complete, top-level section is safe to copy without a full-text review.
// Slice the source instead of node.value to preserve indentation and line endings.
function materialBody(body, nodes) {
  const sections = nodes.filter((n) => n.type === 'heading' && plain(n).trim() === '复用文本')
  if (sections.length !== 1 || sections[0].depth !== 2) return
  const index = nodes.indexOf(sections[0])
  const code = nodes[index + 1]
  if (code?.type !== 'code') return
  for (const node of nodes.slice(index + 2)) {
    if (node.type === 'heading' && node.depth <= 2) break
    if (
      node.type === 'html' &&
      /^<!-- playbook-status: (?:待验证|需复查|已验证) -->$/.test(node.value)
    )
      continue
    if (
      node.type === 'paragraph' &&
      node.children.length === 1 &&
      node.children[0].type === 'link' &&
      plain(node) === '收件箱原文'
    )
      continue
    return
  }
  const source = body.slice(code.position.start.offset, code.position.end.offset)
  const open = source.match(/^(`{3,}|~{3,})[^\r\n]*(?:\r\n|\r|\n)/)
  const close = source.match(/(?:\r\n|\r|\n) {0,3}(`{3,}|~{3,})[ \t]*$/)
  if (!open || !close || !close[1].startsWith(open[1]) || close.index < open[0].length) return
  const snippet = source.slice(open[0].length, close.index)
  if (snippet.trim()) return { snippet, steps: [], key: hash('[]') }
}

// Use a read-only view of actual Markdown nodes. Never treat an example in a code fence as a task.
export function reuse(area, content) {
  const sop = area === 'sop'
  if (!sop && (['inbox', 'skills', 'prompts'].includes(area) || !content.includes('复用文本')))
    return
  const body = visibleBody(content)
  const nodes = fromMarkdown(body, extensions).children
  if (isMaterial(area)) return materialBody(body, nodes)
  const sectioned = nodes.some((n) => n.type === 'heading' && stepTitle.test(plain(n).trim()))
  const steps = []
  let stepDepth = 0,
    snippetDepth = 0,
    snippet
  for (const node of nodes) {
    if (node.type === 'heading') {
      const name = plain(node).trim()
      if (node.depth <= stepDepth) stepDepth = 0
      if (node.depth <= snippetDepth) snippetDepth = 0
      if (stepTitle.test(name)) stepDepth = node.depth
      if (excerptTitle.test(name)) snippetDepth = node.depth
      continue
    }
    if (snippetDepth && node.type === 'code' && node.value.trim()) snippet ??= node.value
    if (!sop) continue
    if (node.type === 'table' && stepDepth) {
      for (const row of node.children.slice(1)) {
        const line = row.children
          .map((cell) => plain(cell).trim())
          .filter(Boolean)
          .join(' · ')
        if (line) steps.push(line)
      }
    }
    if (
      node.type === 'list' &&
      (stepDepth ||
        (!sectioned && (node.ordered || node.children.some((x) => typeof x.checked === 'boolean'))))
    ) {
      for (const item of node.children) {
        if (!stepDepth && !node.ordered && typeof item.checked !== 'boolean') continue
        const line = plain(item).trim()
        if (line) steps.push(line)
      }
    }
  }
  if (steps.length || snippet) return { steps, key: hash(JSON.stringify(steps)), snippet }
}
