import fs from 'node:fs'
import { join } from 'node:path'
import { setImmediate as yieldTurn } from 'node:timers/promises'
import { stat, check, resolve, fileIdentity } from './files.mjs'
import { message } from './operations.mjs'
import { notePath } from './library.mjs'
import { snapshot } from './trees.mjs'
import { isSlug, skillHeader } from './skill-header.mjs'
import { areas, kinds } from '../shared/materials.mjs'
import { inspect, localReferences, skillText } from '../shared/markdown.mjs'

const allowed = new Set([...areas, 'assets', 'templates', 'README.md'])
function linkProblem(root, target, image) {
  const parts = target.split('/')
  if (
    !target ||
    !allowed.has(parts[0]) ||
    parts.some((p) => p.startsWith('.') || p.includes('\\') || /\.local\.md$/i.test(p))
  ) {
    return '超出可核对范围或无法解析'
  }
  let dir = root
  for (const [i, part] of parts.entries()) {
    dir = join(dir, part)
    const s = stat(dir)
    if (!s) return '目标不存在'
    if (s.isSymbolicLink() || (s.isFile() && s.nlink !== 1)) return '链接目标受限'
    const end = i === parts.length - 1
    if (!s.isDirectory() && !(end && s.isFile())) return '目标类型不可用'
    if (end) {
      if (image && !s.isFile()) return '图片目标不是普通文件'
      fs.accessSync(dir, fs.constants.R_OK)
    }
  }
}

// Enumerate the eight formal roots too: the normal catalog excludes broken entries.
export async function inspectAssets(root, db, report) {
  const found = new Set()
  const { fail } = report
  const identities = new Map()
  const problem = (impact, path, reason, details) =>
    report.problem(impact, path, reason, details, identities.get(path))
  const unreadable = new Set()
  const blocked = (path) => {
    unreadable.add(path)
    fail(path + ' 无法读取，请核对权限后复检。')
  }
  function inspectFile(path, skill) {
    const file = resolve(root, notePath(path))
    const before = stat(file)
    check(before, '入口缺失')
    identities.set(path, fileIdentity(before))
    const raw = fs.readFileSync(file, { flag: fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW })
    const text = raw.toString('utf8')
    check(Buffer.from(text).equals(raw) && !text.includes('\0'), '入口不是有效的 UTF-8 文本')
    const info = inspect(path, text)
    if (!text.trim()) problem('blocked', path, '正文为空')
    if (info.warning) problem('review', path, info.warning)
    else {
      try {
        skillText(text)
      } catch {
        problem('review', path, '验证声明重复、位置错误或格式不支持。')
      }
    }
    if (skill) {
      try {
        skillHeader(text, path.split('/')[1])
      } catch (e) {
        problem('blocked', path, message(e))
      }
      try {
        snapshot(join(root, 'skills', path.split('/')[1]))
      } catch (e) {
        problem('blocked', path, '包成员不可用 · ' + message(e))
        if (!e.status) blocked(path)
      }
    }
    for (const { target, image, line } of localReferences(path, text)) {
      let reason
      try {
        reason = linkProblem(root, target, image)
      } catch {
        reason = '目标不可读'
        fail(path + ' · 第 ' + line + ' 行的引用无法读取，请核对权限后复检。')
      }
      if (!reason) continue
      const dest = reason.startsWith('超出') ? '' : target
      problem('review', path, (image ? '图片' : '本地链接') + ' · 第 ' + line + ' 行 · ' + reason, {
        target: dest,
      })
    }
  }
  async function walk(dir) {
    const absolute = join(root, dir)
    let entries
    try {
      const top = stat(absolute)
      if (!top) return
      if (!top.isDirectory()) {
        problem('blocked', dir, '目录为链接或类型异常')
        blocked(dir)
        return
      }
      entries = fs.readdirSync(absolute, { withFileTypes: true })
    } catch {
      blocked(dir)
      return
    }
    for (const entry of entries) {
      const name = entry.name
      if (name.startsWith('.') || /\.local\.md$/i.test(name)) continue
      const local = dir + '/' + name
      const skill = dir === 'skills'
      if (!skill && entry.isDirectory()) {
        await walk(local)
        continue
      }
      if (entry.isSymbolicLink()) {
        problem('blocked', local, '禁止访问符号链接')
        continue
      }
      if (skill ? !entry.isDirectory() : !name.endsWith('.md')) continue
      const path = skill ? local + '/SKILL.md' : local
      found.add(path)
      if (found.size % 12 === 0) await yieldTurn()
      if (skill && !isSlug(name)) {
        problem('blocked', path, 'Skill 目录名称不符合规则')
        continue
      }
      try {
        inspectFile(path, skill)
      } catch (e) {
        if (!e.status || e.code) blocked(path)
        problem('blocked', path, message(e))
      }
    }
  }
  for (const kind of kinds) await walk(kind)
  try {
    for (const entry of db.history.knownPaths()) {
      const { path, generation, pending } = entry
      if (entry.error) {
        fail(entry.error)
        continue
      }
      if (pending) {
        problem('blocked', path, '有未完成的写入，请在版本历史中核对。', { recovery: true })
        continue
      }
      if (
        found.has(path) ||
        generation !== db.generation(path) ||
        [...unreadable].some((dir) => path === dir || path.startsWith(dir + '/'))
      )
        continue
      problem('blocked', path, '已留版的原件缺失，请核对原位置或回收站。')
    }
  } catch {
    fail('无法读取本机历史目录，请核对后复检。')
  }
  report.checked = found.size
}
