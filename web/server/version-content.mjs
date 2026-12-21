import fs from 'node:fs'
import { join } from 'node:path'
import { atomic, check, hash, resolve, stat } from './files.mjs'
import {
  component,
  contentVersion,
  directory,
  readChecked,
  snapshot,
  uniqueName,
} from './trees.mjs'
import { conflict } from './operations.mjs'
import { digest } from './local-record.mjs'
import { transferText } from '../shared/markdown.mjs'

export const historyDir = 'asset-history'
const base = ['.playbook', historyDir]
const invalid = '历史版本不完整或已损坏，请核对本机记录。'
export const diskOwner = (s) => hash([s.dev, s.ino, s.birthtimeMs].join(':'))

// Callers validate the formal note path. A Skill belongs to its enclosing directory.
export function onDisk(root, path, optional = false) {
  const parts = path.split('/')
  const entry = parts.pop()
  const skill = parts[0] === 'skills'
  const name = skill ? parts.pop() : entry
  const parent = directory(root, parts)
  uniqueName(parent, name, 409)
  const file = join(parent, name)
  const info = stat(file)
  if (!info && optional) return null
  conflict(info, '原件已移走，请先检查回收站。')
  const tree = snapshot(file, skill ? undefined : entry)
  const main = tree.entries.find((e) => e.path === entry && e.type === 'file')
  if (!main && optional && !tree.entries.length) return null
  conflict(main, '缺少正式入口，请先检查原件。')
  conflict(diskOwner(stat(file)) === diskOwner(info))
  return {
    ...tree,
    file,
    entry,
    skill,
    owner: diskOwner(info),
    read: (item) => readChecked(skill ? join(file, item.path) : file, item),
  }
}

export function withEntry(before, path, text) {
  const entry = path.split('/').at(-1)
  const bytes = Buffer.from(text)
  // Keep the same property order as snapshot, including on the first save.
  const entries = before
    ? before.entries.map((e) =>
        e.path === entry ? { ...e, size: bytes.length, hash: hash(bytes) } : e,
      )
    : [{ path: entry, type: 'file', size: bytes.length, exec: 0, hash: hash(bytes) }]
  return {
    entries,
    digest: contentVersion(entries),
    entry,
    read: (item) => (item.path === entry ? bytes : before.read(item)),
  }
}

// A classification-only edit must be visible in history without invalidating verification.
export function evidenceDigest(tree) {
  const main = tree.entries.find((e) => e.path === tree.entry)
  const source = tree.read(main).toString('utf8')
  try {
    const plain = transferText(source, null, true)
    return contentVersion(
      tree.entries.map((e) =>
        e !== main ? e : { ...e, size: Buffer.byteLength(plain), hash: hash(plain) },
      ),
    )
  } catch {
    return tree.digest
  }
}

export function versionContent(root) {
  function object(kind, key, create = false) {
    check(digest(key), invalid)
    return resolve(root, [...base, kind, key], create, 409)
  }
  function read(kind, key) {
    const file = object(kind, key)
    conflict(stat(file), invalid)
    const bytes = fs.readFileSync(file, { flag: fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW })
    conflict(hash(bytes) === key, invalid)
    return bytes
  }
  function put(kind, key, bytes) {
    const dest = object(kind, key, true)
    conflict(hash(bytes) === key)
    if (!stat(dest)) atomic(dest, bytes)
    read(kind, key)
  }
  function save(tree) {
    const done = new Set()
    for (const item of tree.entries) {
      if (item.type !== 'file' || done.has(item.hash)) continue
      put('files', item.hash, tree.read(item))
      done.add(item.hash)
    }
    put('manifests', tree.digest, JSON.stringify(tree.entries))
  }
  function get(path, key) {
    const list = JSON.parse(read('manifests', key).toString('utf8'))
    const entry = path.split('/').at(-1)
    const skill = path.startsWith('skills/')
    conflict(Array.isArray(list) && list.length && (skill || list.length === 1), invalid)
    const names = new Set()
    const folders = new Set([''])
    for (const e of list) {
      const parts = e.path.split('/').map(component)
      const normalized = e.path.normalize('NFC').toLowerCase()
      conflict(!names.has(normalized) && folders.has(parts.slice(0, -1).join('/')), invalid)
      names.add(normalized)
      if (e.type === 'dir') {
        conflict(e.size === 0 && e.exec === 0, invalid)
        folders.add(e.path)
      } else {
        conflict(
          e.type === 'file' &&
            digest(e.hash) &&
            Number.isSafeInteger(e.size) &&
            e.size >= 0 &&
            Number.isInteger(e.exec) &&
            (e.exec & 0o111) === e.exec,
          invalid,
        )
      }
    }
    conflict(
      list.some((e) => e.path === entry && e.type === 'file'),
      invalid,
    )
    return {
      entries: list,
      skill,
      entry,
      digest: key,
      read: (e) => {
        const bytes = read('files', e.hash)
        conflict(bytes.length === e.size, invalid)
        return bytes
      },
    }
  }
  return { get, save }
}
