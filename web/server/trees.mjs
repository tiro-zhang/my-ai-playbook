import fs from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { check, stat, hash, fileIdentity } from './files.mjs'
import { conflict } from './operations.mjs'

const fold = (name) => name.normalize('NFC').toLowerCase()
export function component(name) {
  check(
    typeof name === 'string' &&
      !!name &&
      name !== '.' &&
      name !== '..' &&
      !/[\\/\x00-\x1f\uFFFD]/.test(name),
    '文件名包含不安全的字符',
  )
  return name
}

// Only descend from a configured root. Never mkdir through an unchecked parent.
export function directory(base, parts = [], create = false) {
  let dir = base
  check(stat(dir)?.isDirectory(), '根目录不可用或是链接')
  for (const part of parts) {
    dir = join(dir, component(part))
    if (!stat(dir) && create) fs.mkdirSync(dir, { mode: 0o700 })
    const s = stat(dir)
    if (s) check(s.isDirectory(), '目录不可用或包含链接')
  }
  return dir
}

export function uniqueName(dir, name, conflictStatus = 400, listing) {
  component(name)
  if (!stat(dir)) return
  check(stat(dir).isDirectory(), '目标目录不可用')
  check(
    !(listing ?? fs.readdirSync(dir)).some((x) => x !== name && fold(x) === fold(name)),
    '同名路径的大小写或字符形式冲突',
    conflictStatus,
  )
}

function ordinary(s, rel) {
  check(s?.isFile() && s.nlink === 1, '文件不可用或包含链接、特殊文件 · ' + rel)
}

function fileDigest(path, s, rel) {
  ordinary(s, rel)
  const fd = fs.openSync(path, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW)
  try {
    const info = fs.fstatSync(fd)
    conflict(info.ino === s.ino && info.dev === s.dev && info.nlink === 1)
    const buffer = Buffer.allocUnsafe(64 * 1024)
    const h = createHash('sha256')
    let bytes = 0
    for (;;) {
      const size = fs.readSync(fd, buffer, 0, buffer.length, null)
      if (!size) break
      h.update(buffer.subarray(0, size))
      bytes += size
    }
    const end = fs.fstatSync(fd)
    conflict(bytes === info.size && end.mtimeMs === info.mtimeMs && end.nlink === 1)
    return h.digest('hex')
  } finally {
    fs.closeSync(fd)
  }
}

export function contentVersion(entries) {
  return hash(JSON.stringify(entries))
}

// An optional file name describes a single Markdown asset, including inside the trash.
export function snapshot(path, singleName) {
  return walkTree(path, singleName, true)
}

// Search must reject unsafe packages without opening scripts, private files or large media.
export function inventory(path) {
  return walkTree(path, undefined, false)
}

function walkTree(path, singleName, digestFiles) {
  const entries = []
  const identities = []
  const root = stat(path)
  check(root, '文件已移走，请刷新后重试', 409)
  function walk(file, rel, s) {
    check(s, '文件已移走，请刷新后重试', 409)
    identities.push(digestFiles ? [s.dev, s.ino, s.mode, s.mtimeMs] : fileIdentity(s))
    if (s.isDirectory() && !singleName) {
      if (rel) entries.push({ path: rel, type: 'dir', size: 0, exec: 0 })
      const seen = new Set()
      for (const name of fs.readdirSync(file).sort()) {
        component(name)
        const key = fold(name)
        check(!seen.has(key), '目录存在同名冲突 · ' + name)
        seen.add(key)
        const child = join(file, name)
        walk(child, rel ? rel + '/' + name : name, stat(child))
      }
    } else {
      if (!digestFiles) ordinary(s, rel)
      entries.push({
        path: rel,
        type: 'file',
        size: s.size,
        exec: s.mode & 0o111,
        ...(digestFiles ? { hash: fileDigest(file, s, rel) } : { identity: fileIdentity(s) }),
      })
    }
  }
  if (!singleName) check(root.isDirectory(), '目标被占用或目录为链接')
  walk(path, singleName || '', root)
  if (!digestFiles) return { entries, version: hash(JSON.stringify([identities, entries])) }
  return {
    entries,
    version: hash(JSON.stringify([identities, entries])),
    digest: contentVersion(entries),
  }
}

export function summary(entries) {
  let count = 0,
    size = 0
  for (const entry of entries)
    if (entry.type === 'file') {
      count++
      size += entry.size
    }
  return { count, size }
}

export function readChecked(path, entry) {
  ordinary(stat(path), entry.path)
  const data = fs.readFileSync(path, { flag: fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW })
  conflict(hash(data) === entry.hash)
  return data
}

// All ancestors are checked by the caller. Reserve a missing name before publication.
// A failed rename may discard only our own still-empty reservation.
export function moveFree(source, dest, single = false) {
  conflict(!stat(dest), '原路径已被占用，请核对现有内容')
  if (single) {
    ordinary(stat(source), '原件')
    fs.linkSync(source, dest)
    try {
      fs.unlinkSync(source)
    } catch (error) {
      if (stat(dest)?.ino === stat(source)?.ino) fs.unlinkSync(dest)
      throw error
    }
    return
  }
  check(stat(source)?.isDirectory(), '原目录不可用')
  fs.mkdirSync(dest, { mode: 0o700 })
  const reservation = stat(dest)
  try {
    conflict(stat(dest)?.ino === reservation.ino && fs.readdirSync(dest).length === 0)
    fs.renameSync(source, dest)
  } catch (error) {
    if (
      stat(dest)?.ino === reservation.ino &&
      stat(dest)?.isDirectory() &&
      !fs.readdirSync(dest).length
    )
      fs.rmdirSync(dest)
    throw error
  }
}

// Walk the verified list bottom up. Unknown additions are never recursively removed.
export function removeKnown(path, entries, single = false) {
  for (const e of [...entries].reverse()) {
    const parts = e.path.split('/').map(component)
    const name = parts.pop()
    const target = single ? path : join(directory(path, parts), name)
    const s = stat(target)
    if (e.type === 'dir') {
      conflict(s?.isDirectory())
      fs.rmdirSync(target)
    } else {
      conflict(fileDigest(target, s, e.path) === e.hash && (s.mode & 0o111) === e.exec)
      fs.unlinkSync(target)
    }
  }
  if (!single) fs.rmdirSync(path)
}
