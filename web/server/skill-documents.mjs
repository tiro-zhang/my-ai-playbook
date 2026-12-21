import fs from 'node:fs'
import { join } from 'node:path'
import { configName } from '../shared/materials.mjs'
import { check, fileIdentity, hash, resolve, stat } from './files.mjs'
import { conflict } from './operations.mjs'

const mib = 1024 ** 2
export const maxTextBytes = 8 * mib
export const tooLarge = '文件超过 8 MiB，仅显示文件信息'

export function isDocument(file) {
  const parts = file.split('/')
  return (
    file !== 'SKILL.md' &&
    !parts.some((p) => p.startsWith('.')) &&
    !configName.test(parts.at(-1)) &&
    !/\.local\.md$/i.test(file) &&
    /\.(?:md|markdown|txt)$/i.test(file)
  )
}

// The optional UTF-8 BOM is not part of a script's interpreter directive.
export const hasShebang = (text) => /^\uFEFF?#!/.test(text)

// The reader can also display scripts as source. Only the search caller narrows the file types.
export function previewText(file, bytes) {
  const text = bytes.toString('utf8')
  if (!Buffer.from(text).equals(bytes) || /[\0-\x08\x0b\x0c\x0e-\x1f]/.test(text))
    return { reason: '二进制或非 UTF-8 文本，无法预览' }
  return { text, markdown: bytes.length <= mib && /\.(md|markdown)$/i.test(file) }
}

export function documentVersion(dir, ref, file, digest) {
  const parts = file.split('/')
  const target = resolve(dir, parts, false, 409)
  const entry = stat(join(dir, 'SKILL.md'))
  const folder = stat(dir)
  const info = stat(target)
  conflict(
    folder?.isDirectory() &&
      entry?.isFile() &&
      entry.nlink === 1 &&
      info?.isFile() &&
      info.nlink === 1,
  )
  return hash(
    JSON.stringify([
      ref.path,
      ref.revision,
      fileIdentity(folder),
      fileIdentity(entry),
      file,
      fileIdentity(info),
      digest,
    ]),
  )
}

// A file can grow or change type after the directory walk. Bound the read by the observed size.
export function readDocument(dir, entry) {
  const parts = entry.path.split('/')
  const target = resolve(dir, parts, false, 409)
  const same = (s) => s?.isFile() && s.nlink === 1 && fileIdentity(s) === entry.identity
  conflict(same(stat(target)))
  const fd = fs.openSync(
    target,
    fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK,
  )
  try {
    conflict(same(fs.fstatSync(fd)))
    check(entry.path === 'SKILL.md' || entry.size <= maxTextBytes, tooLarge)
    const buffer = Buffer.alloc(entry.size)
    let at = 0
    while (at < buffer.length) {
      const size = fs.readSync(fd, buffer, at, buffer.length - at, null)
      conflict(size > 0)
      at += size
    }
    conflict(same(fs.fstatSync(fd)) && same(stat(resolve(dir, parts, false, 409))))
    return buffer
  } finally {
    fs.closeSync(fd)
  }
}
