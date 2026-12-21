// Directory keys are also used by the reader, draft store, import and trash.
export const templates = {
  prompts: 'prompt',
  skills: 'skill',
  rules: 'rule',
  contexts: 'context',
  sop: 'sop',
  tools: 'tool',
  cases: 'case',
  principles: 'principle',
}
export const kinds = Object.keys(templates)
export const areas = ['inbox', ...kinds]
export const groups = {
  rules: ['全局', '项目', '专项'],
  contexts: ['个人', '项目', '业务', '技术'],
}
export const isMaterial = (area) => area === 'rules' || area === 'contexts'
export const isComposable = (area) => area === 'prompts' || isMaterial(area)
export function groupOf(path) {
  const parts = path.split('/')
  return parts.length > 2 ? parts[1] : '未分类'
}
// The editor and import preflight must agree on the complete persisted fields.
export function editFields(category, name, path, base, text) {
  const parts = path.split('/')
  return {
    category,
    name,
    path,
    base,
    text,
    folder: parts.slice(1, -1).join('/'),
    slug: parts[1] || '',
  }
}
export const ruleSources = {
  'project-agents': { label: '当前项目', file: 'AGENTS.md', title: '当前项目协作规则' },
  'project-claude': { label: '当前项目', file: 'CLAUDE.md', title: '当前项目 Claude 规则' },
  codex: { label: 'Codex 用户目录', file: '~/.codex/AGENTS.md', title: 'Codex 通用协作规则' },
  claude: { label: 'Claude 用户目录', file: '~/.claude/CLAUDE.md', title: 'Claude 通用协作规则' },
}
export const byteLimit = 4 * 1024 * 1024
export const configName = /^(?:agents(?:\.override)?|claude(?:\.local)?)\.md$/i
export const renameHint = '请改用描述用途的名称，避免与生效配置同名'
export function nameIssue(name) {
  if (
    !name ||
    name !== name.trim() ||
    name.startsWith('.') ||
    /[\\/:*?"<>|\x00-\x1f\u007f\u2028\u2029]/.test(name) ||
    !name.isWellFormed()
  )
    return '请填写有效的单行名称，不能包含路径或特殊字符'
  if (configName.test(name) || configName.test(name + '.md')) return renameHint
  if (/\.local$/i.test(name)) return '文件名不能以 .local 结尾'
  if (new TextEncoder().encode(name + '.md').length > 255) return '文件名过长，请缩短名称'
}
export function textIssue(body) {
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(body) || !body.isWellFormed())
    return '内容含有二进制或无效字符，请使用纯文本 Markdown'
  if (!body.trim()) return '正文为空，请补充文字或重新选择'
  if (new TextEncoder().encode(body).length > byteLimit) return '单份文件超过 4 MiB，请缩减正文'
}
export function decodeMarkdown(bytes) {
  if (bytes.byteLength > byteLimit) throw Error('单份文件超过 4 MiB，请缩减正文')
  let body
  try {
    body = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw Error('文件不是有效的 UTF-8 文本，请转换编码后重试')
  }
  const reason = textIssue(body)
  if (reason) throw Error(reason)
  return body
}

// Keep the document inside one literal, non-executing Markdown code block.
export function textBlock(value) {
  let size = 3
  for (const match of value.matchAll(/`+/g)) size = Math.max(size, match[0].length + 1)
  const fence = '`'.repeat(size)
  return fence + 'text\n' + value + (value.endsWith('\r') ? '\r\n' : '\n') + fence
}
export const materialSection = (body) => '## 复用文本\n\n' + textBlock(body)
