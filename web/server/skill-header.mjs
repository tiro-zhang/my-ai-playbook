import { parseDocument } from 'yaml'
import { check } from './files.mjs'

export const isSlug = (name) => typeof name === 'string' && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)

// Parse only the YAML header. Never emit YAML or interpret the rest of the package.
export function parseHeader(text) {
  const header = text.match(/^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/)
  check(header, '缺少完整的 SKILL.md 文件头')
  let fields
  try {
    const doc = parseDocument(header[1], {
      prettyErrors: false,
      uniqueKeys: true,
      strict: true,
      schema: 'failsafe',
    })
    if (doc.errors.length || doc.warnings.length) throw Error()
    fields = doc.toJS({ maxAliasCount: 0 })
  } catch {
    check(false, '无法解析 SKILL.md 文件头，请核对 YAML')
  }
  return fields
}

export function skillHeader(text, name, fallback = '未填写') {
  const fields = parseHeader(text)
  check(isSlug(name) && fields?.name === name, 'Skill 的 name 必须与目录名一致')
  check(
    fields.description == null || typeof fields.description === 'string',
    'Skill 描述必须是文本',
  )
  return fields.description?.trim() || fallback
}
