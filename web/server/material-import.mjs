import fs from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { availableMaterial } from './library.mjs'
import { check, hash, stat } from './files.mjs'
import { conflict, exact, execute, message, plans } from './operations.mjs'
import { directory } from './trees.mjs'
import {
  byteLimit,
  decodeMarkdown,
  editFields,
  groups,
  isMaterial,
  materialSection,
  nameIssue,
  ruleSources,
  textIssue,
} from '../shared/materials.mjs'

const stale = '来源已变化或不可用，请保留脱敏修改，重新读取并核对'
const signature = (s) => [s.dev, s.ino, s.mode, s.size, s.mtimeMs, s.ctimeMs].join(':')
const digest = (value) => hash(JSON.stringify(value))

// These are the only local paths the service can inspect. A scan does not read bodies.
function locate(project, home, id) {
  const { file } = ruleSources[id]
  const personal = file.startsWith('~/')
  const parts = (personal ? file.slice(2) : file).split('/')
  const name = parts.pop()
  let parent = directory(personal ? home : project)
  for (const part of parts) {
    parent = directory(parent, [part])
    const info = stat(parent)
    check(info, '未找到来源目录', 404)
    check(info.mode & 0o111, '无权限访问来源目录', 403)
  }
  const path = join(parent, name)
  const info = stat(path)
  check(info, '未找到文件', 404)
  check(info.isFile() && info.nlink === 1, '不支持目录、链接或特殊文件')
  check(info.mode & 0o444, '没有读取权限', 403)
  fs.accessSync(path, fs.constants.R_OK)
  check(info.size <= byteLimit, '单份文件超过 4 MiB，请缩减正文', 413)
  return { path, info }
}

function sourceSnapshot(project, home, id) {
  const { path, info } = locate(project, home, id)
  const fd = fs.openSync(
    path,
    fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK,
  )
  try {
    const before = fs.fstatSync(fd)
    conflict(before.isFile() && before.nlink === 1 && signature(before) === signature(info), stale)
    const bytes = Buffer.alloc(before.size)
    let offset = 0
    while (offset < bytes.length) {
      const count = fs.readSync(fd, bytes, offset, bytes.length - offset, null)
      conflict(count > 0, stale)
      offset += count
    }
    const after = fs.fstatSync(fd)
    conflict(after.nlink === 1 && signature(after) === signature(before), stale)
    return { bytes, version: digest([signature(after), hash(bytes)]) }
  } finally {
    fs.closeSync(fd)
  }
}

function target(item) {
  exact(item, ['id', 'type', 'name', 'group', 'body', 'source'])
  const { id, type, name, group, body, source } = item
  check(typeof id === 'string' && /^[a-z0-9-]{1,64}$/i.test(id), '材料标识无效')
  check(isMaterial(type) && groups[type].includes(group), '请选择有效的类型和分类')
  check(typeof name === 'string' && typeof body === 'string', '请填写名称和正文')
  const invalid = nameIssue(name) || textIssue(body)
  check(!invalid, invalid)
  if (source !== undefined)
    check(
      typeof source === 'string' && source && Object.hasOwn(ruleSources, id) && type === 'rules',
      '扫描来源只能收录为规则',
    )
  else check(!Object.hasOwn(ruleSources, id), '请重新读取所选来源')
  const path = [type, group, name + '.md'].join('/')
  // A title is literal text, including any Markdown link or inline formatting syntax.
  const title = name.replace(/[!#&*[\]_`~]/g, '\\$&')
  const content = '# ' + title + '\n\n' + materialSection(body) + '\n'
  checkEditable(type, name, path, content)
  return { path, content }
}

export function checkEditable(type, name, path, content) {
  // Check both editor requests after wrapping and JSON escaping. A draft update
  // includes the UUID and SHA-256 revision and is always larger than its first save.
  const revision = hash(content)
  const draft = { id: 'x'.repeat(36), revision }
  const fields = editFields(type, name, path, revision, content)
  check(
    Buffer.byteLength(JSON.stringify({ ...draft, fields })) <= byteLimit &&
      Buffer.byteLength(JSON.stringify({ path, content, revision, draft })) <= byteLimit,
    '生成的 Markdown 超过 4 MiB 保存限制，请缩减正文或过长的代码围栏',
    413,
  )
}

export function materialImport(project, db, home = homedir()) {
  const scans = plans(),
    reads = plans(),
    confirmations = plans()
  function scan(input) {
    exact(input, ['sources'])
    const { sources } = input
    check(
      Array.isArray(sources) &&
        sources.length &&
        new Set(sources).size === sources.length &&
        sources.every((id) => typeof id === 'string' && Object.hasOwn(ruleSources, id)),
      '请勾选有效的规则来源',
    )
    const candidates = sources.map((id) => {
      const item = { id, ...ruleSources[id] }
      try {
        const { info } = locate(project, home, id)
        return { ...item, size: info.size, status: 'ready' }
      } catch (error) {
        const denied = error.status === 403 || ['EACCES', 'EPERM'].includes(error.code)
        return {
          ...item,
          status: error.status === 404 ? 'missing' : denied ? 'denied' : 'unsupported',
          error: denied ? '没有读取权限' : message(error),
        }
      }
    })
    const selected = candidates.filter((x) => x.status === 'ready').map((x) => x.id)
    return { scan: scans.issue({ selected }), candidates }
  }
  function read(input) {
    exact(input, ['scan', 'id'])
    const { scan, id } = input
    check(scans.get(scan).selected.includes(id), '请从本次可读候选中选择')
    let current
    try {
      current = sourceSnapshot(project, home, id)
    } catch (error) {
      check(false, message(error), error.status || 409)
    }
    let body
    try {
      body = decodeMarkdown(current.bytes)
    } catch (error) {
      check(false, error.message)
    }
    return { body, source: reads.issue({ id, scan, version: current.version }) }
  }
  function verify(item) {
    if (!item.source) return
    const reading = reads.get(item.source)
    check(reading.id === item.id, '来源与选择不一致', 403)
    scans.get(reading.scan)
    try {
      conflict(sourceSnapshot(project, home, item.id).version === reading.version, stale)
    } catch {
      conflict(false, stale)
    }
  }

  function preview(input) {
    exact(input, ['items'])
    const { items } = input
    check(Array.isArray(items) && items.length, '请先选择材料')
    const targets = items.map(target)
    check(new Set(items.map((x) => x.id)).size === items.length, '请移除重复材料')
    // Account for JSON escaping and the confirmation token before accepting a plan.
    check(
      Buffer.byteLength(JSON.stringify({ items, token: 'x'.repeat(36) })) <= byteLimit,
      '请求超过 4 MiB，请缩减正文或分批导入',
      413,
    )
    const counts = new Map()
    const keys = targets.map((x) => x.path.normalize('NFC').toLowerCase())
    for (const key of keys) counts.set(key, (counts.get(key) || 0) + 1)
    const entries = items.map((item, i) => {
      const { path, content } = targets[i]
      try {
        verify(item)
        conflict(counts.get(keys[i]) === 1, '本批目标重名，请修改名称或移除')
        availableMaterial(project, path)
        return { id: item.id, path, content }
      } catch (error) {
        if (error.status === 403) throw error
        return { id: item.id, path, error: message(error) }
      }
    })
    const token = entries.some((x) => x.error)
      ? undefined
      : confirmations.issue({ selection: digest(items), files: digest(targets) })
    return { items: entries, token }
  }
  function commit(input) {
    exact(input, ['token', 'items'])
    const { token, items } = input
    const plan = confirmations.take({ token })
    conflict(
      Array.isArray(items) && plan.selection === digest(items),
      '清单或内容已变化，请重新预览',
    )
    const targets = items.map(target)
    conflict(plan.files === digest(targets), '待保存文件已变化，请重新预览')
    return execute(
      items.map((item, i) => ({ ...item, ...targets[i] })),
      (item) => {
        try {
          return db.createMaterial(item.path, item.content, () => verify(item))
        } catch (error) {
          return {
            path: item.path,
            status: error.status === 409 || error.code === 'EEXIST' ? 'conflict' : 'failed',
            error: message(error),
          }
        }
      },
    )
  }
  function cancel(input) {
    scans.cancel(input)
    reads.cancel(input)
    return confirmations.cancel(input)
  }
  return { scan, read, preview, commit, cancel }
}
