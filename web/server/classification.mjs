import { join } from 'node:path'
import { inspect, setFields, unique } from '../shared/markdown.mjs'
import { textIssue } from '../shared/materials.mjs'
import { check, fileIdentity, hash, stat } from './files.mjs'
import { notePath } from './library.mjs'
import { checkEditable } from './material-import.mjs'
import { conflict, exact, execute, locked, message, plans } from './operations.mjs'
import { skillHeader } from './skill-header.mjs'
import { directory, readChecked, snapshot, uniqueName } from './trees.mjs'

const dimensions = ['scenes', 'tags']
const lower = (value) => value.toLowerCase()

function changes(input) {
  const result = {}
  for (const side of ['add', 'remove']) {
    const fields = input[side] === undefined ? {} : input[side]
    exact(fields, dimensions)
    result[side] = {}
    for (const key of dimensions) {
      const values = fields[key] === undefined ? [] : fields[key]
      check(
        Array.isArray(values) &&
          values.every(
            (value) =>
              typeof value === 'string' &&
              value.trim() &&
              value.isWellFormed() &&
              !/[\x00-\x1f\x7f]/.test(value),
          ),
        '请填写非空的单行场景或标签',
      )
      result[side][key] = unique(values)
    }
  }
  const { add, remove } = result
  check(
    dimensions.some((key) => add[key].length || remove[key].length),
    '请选择要增减的分类',
  )
  for (const key of dimensions) {
    const removed = new Set(remove[key].map(lower))
    check(!add[key].some((value) => removed.has(lower(value))), '不能同时添加和移除同一值')
  }
  return result
}

// Resolve exact spellings as well as path components, including on case-insensitive volumes.
function readEntry(root, db, path) {
  const parts = notePath(path)
  let file = directory(root)
  for (const [index, part] of parts.entries()) {
    uniqueName(file, part, 409)
    file = join(file, part)
    if (index < parts.length - 1)
      conflict(stat(file)?.isDirectory(), '原目录已变化或移走，请重新核对')
  }
  const identity = fileIdentity(stat(file))
  const entry = snapshot(file, path).entries[0]
  const bytes = readChecked(file, entry)
  conflict(identity === fileIdentity(stat(file)))
  const content = bytes.toString('utf8')
  check(Buffer.from(content).equals(bytes), '原文件不是有效的 UTF-8 文本')
  const problem = textIssue(content)
  check(!problem, problem)
  if (parts[0] === 'skills') skillHeader(content, parts[1])
  return { content, identity, revision: db.revisionFor(path, entry.hash) }
}

export function classification(root, db) {
  const tokens = plans()
  function compute({ path, revision }, { add, remove }) {
    const original = readEntry(root, db, path)
    conflict(original.revision === revision, '版本已变化，请核对最新内容')
    const info = inspect(path, original.content)
    check(!info.warning, info.warning)
    const before = { scenes: info.scenes, tags: info.tags }
    const after = { ...before },
      patch = {}
    for (const key of dimensions) {
      const removed = new Set(remove[key].map(lower))
      const values = unique([...before[key].filter((x) => !removed.has(lower(x))), ...add[key]])
      if (JSON.stringify(values) !== JSON.stringify(before[key])) patch[key] = after[key] = values
    }
    const ready = Object.keys(patch).length > 0
    const report = { path, before, after, status: ready ? 'ready' : 'unchanged' }
    if (!ready) return { report }
    const content = setFields(original.content, patch)
    checkEditable(path.split('/')[0], info.title, path, content)
    return { path, revision, identity: original.identity, content, digest: hash(content), report }
  }

  function preview(input) {
    exact(input, ['items', 'add', 'remove'])
    check(Array.isArray(input.items) && input.items.length, '请先选择正式资产')
    const delta = changes(input)
    const paths = new Set()
    let count = 0
    const plan = input.items.map((item) => {
      exact(item, ['path', 'revision'])
      const { path, revision } = item
      check(notePath(path)[0] !== 'inbox', '仅可整理正式资产')
      check(!paths.has(path), '请勿重复选择同一条目')
      paths.add(path)
      check(typeof revision === 'string' && revision, '缺少资产版本')
      try {
        const { report, identity, digest } = compute(item, delta)
        if (report.status === 'ready') count++
        return { id: path, path, revision, identity, digest, report }
      } catch (error) {
        const status = error.status === 409 ? 'conflict' : 'blocked'
        return { id: path, path, report: { path, status, error: message(error) } }
      }
    })
    const items = plan.map((item) => item.report)
    return { items, count, token: count ? tokens.issue({ items: plan, delta }) : undefined }
  }

  function commit(input) {
    const { items, delta } = tokens.take(input)
    return execute(items, (item) => {
      if (item.report.status !== 'ready') return item.report
      return locked(root, () => {
        const next = compute(item, delta)
        conflict(
          next.identity === item.identity && next.digest === item.digest,
          '原文件已替换，请重新核对',
        )
        let saved
        try {
          saved = db.saveClassification(next)
          conflict(readEntry(root, db, item.path).revision === saved.revision)
          return { ...saved, status: 'updated' }
        } catch (error) {
          if (!saved && !error.uncertain) throw error
          return {
            path: item.path,
            status: 'uncertain',
            error: '已写入但无法确认结果，请先核对磁盘内容',
          }
        }
      })
    })
  }
  return { preview, commit, cancel: tokens.cancel }
}
