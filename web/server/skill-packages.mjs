import fs from 'node:fs'
import { join, relative, isAbsolute, sep } from 'node:path'
import { check, stat, hash } from './files.mjs'
import { conflict } from './operations.mjs'
import { directory, uniqueName, contentVersion, snapshot, readChecked, summary } from './trees.mjs'
import { isSlug, skillHeader } from './skill-header.mjs'
import { transferText } from '../shared/markdown.mjs'

export const userRoots = ['codex', 'agents']
export const imports = [...userRoots, 'project']
const entry = 'SKILL.md'
export const assetPath = (name) => 'skills/' + name + '/' + entry
const inside = (parent, child) => {
  const path = relative(parent, child)
  return !path || (path !== '..' && !path.startsWith('..' + sep) && !isAbsolute(path))
}

export function skillRoots(project, home) {
  const root = fs.realpathSync(directory(project))
  const paths = {
    library: [root, ['skills']],
    project: [root, ['.agents', 'skills']],
    codex: [home, ['.codex', 'skills']],
    agents: [home, ['.agents', 'skills']],
  }
  return (id, create = false) => {
    check(Object.hasOwn(paths, id) && (!create || id !== 'project'), '不支持的 Skill 目录')
    const [base, parts] = paths[id]
    const dir = directory(fs.realpathSync(directory(base)), parts)
    if (id !== 'library') {
      const lib = join(root, 'skills')
      check(!inside(lib, dir) && !inside(dir, lib), '来源与资产目录重叠')
      if (id !== 'project') {
        const tools = join(root, '.agents', 'skills')
        check(
          !inside(tools, dir) && !inside(dir, tools) && !inside(dir, root),
          '用户目录与项目目录重叠',
        )
      }
    }
    return create ? directory(fs.realpathSync(base), parts, true) : dir
  }
}

function pack(dir, name, optional = false) {
  uniqueName(dir, name)
  const path = join(dir, name)
  if (!stat(path)) {
    if (optional) return null
    conflict(false, '来源目录已移走，请重新扫描')
  }
  const tree = snapshot(path)
  const main = tree.entries.find((e) => e.path === entry && e.type === 'file')
  check(main, optional ? '目标被占用，目录中没有 SKILL.md' : '缺少 SKILL.md')
  const bytes = readChecked(join(path, entry), main)
  const text = bytes.toString('utf8')
  check(Buffer.from(text).equals(bytes) && !text.includes('\0'), 'SKILL.md 需要使用 UTF-8 文本')
  const description = skillHeader(text, name)
  let plain
  try {
    plain = transferText(text, null, true)
  } catch (error) {
    check(false, error.message)
  }
  return { ...tree, path, text, plain, description }
}

function replaceEntry(entries, text) {
  return entries.map((file) =>
    file.path === entry ? { ...file, size: Buffer.byteLength(text), hash: hash(text) } : file,
  )
}

function changes(before, after) {
  const current = new Map(before.map((e) => [e.path, e]))
  const result = []
  for (const file of after) {
    const old = current.get(file.path)
    current.delete(file.path)
    const permission = old && file.exec !== old.exec
    const action = !old
      ? 'add'
      : old.type !== file.type || file.hash !== old.hash
        ? 'change'
        : permission
          ? 'mode'
          : null
    if (action) result.push({ path: file.path, action, before: old, after: file })
  }
  for (const old of current.values()) result.push({ path: old.path, action: 'remove', before: old })
  return result
}

export function compare(roots, db, choice) {
  const { root, name, to, overwrite } = choice
  check(isSlug(name), 'Skill 目录名应使用小写英文、数字和连字符')
  const source = pack(roots(root), name)
  const target = pack(roots(to), name, true)
  const importing = to === 'library'
  // A resource-only update must not reformat the stored entry or its management comments.
  const text =
    importing && source.plain === target?.plain
      ? target.text
      : transferText(source.text, target?.text, !importing)
  const expected = replaceEntry(source.entries, text)
  const same =
    target &&
    contentVersion(replaceEntry(source.entries, source.plain)) ===
      contentVersion(replaceEntry(target.entries, target.plain))
  const status = !target ? 'new' : same ? 'same' : 'changed'
  const action =
    status === 'new' ? 'create' : status === 'changed' && overwrite ? 'replace' : 'skip'
  const view = {
    id: root + '/' + name,
    root,
    name,
    to,
    description: source.description,
    status,
    action,
    entries: source.entries,
    ...summary(source.entries),
    changes: same ? [] : changes(target?.entries ?? [], expected),
    managed: source.text !== text || !!(target && target.plain !== target.text),
  }
  const version = hash(
    JSON.stringify([
      source.version,
      target?.version,
      db.generation(assetPath(name)),
      contentVersion(expected),
    ]),
  )
  return { view, version, source, target, text, expected }
}

export function fileDiff(live, path) {
  const diff = live.view.changes.find((c) => c.path === path)
  check(diff, '请从差异清单中选择文件')
  function side(file, pack, output) {
    if (file?.type !== 'file') return null
    const data =
      output && path === entry ? Buffer.from(live.text) : readChecked(join(pack.path, path), file)
    const text = data.toString('utf8')
    if (data.includes(0) || !Buffer.from(text).equals(data)) return { binary: true }
    return { text }
  }
  return {
    before: side(diff.before, live.target, false),
    after: side(diff.after, live.source, true),
  }
}

// Copy only the manifest. The directory itself is private, fresh and excluded from discovery.
export function copyPack(source, text, dest) {
  fs.mkdirSync(dest, { mode: 0o700 })
  for (const file of source.entries) {
    const target = join(dest, file.path)
    if (file.type === 'dir') {
      fs.mkdirSync(target, { mode: 0o700 })
      continue
    }
    const original = join(source.path, file.path)
    const s = stat(original)
    conflict(s?.isFile() && s.nlink === 1)
    if (file.path === entry) fs.writeFileSync(target, text, { flag: 'wx', mode: 0o600 })
    else {
      const from = fs.openSync(original, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW)
      try {
        const info = fs.fstatSync(from)
        conflict(info.ino === s.ino && info.dev === s.dev && info.nlink === 1)
        const out = fs.openSync(target, 'wx', 0o600)
        try {
          const block = Buffer.allocUnsafe(64 * 1024)
          for (;;) {
            const size = fs.readSync(from, block, 0, block.length, null)
            if (!size) break
            fs.writeFileSync(out, block.subarray(0, size))
          }
        } finally {
          fs.closeSync(out)
        }
      } finally {
        fs.closeSync(from)
      }
    }
    fs.chmodSync(target, s.mode & 0o777)
  }
}
