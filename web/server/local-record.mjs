import fs from 'node:fs'
import { atomic, check, fileIdentity, hash, resolve, stat } from './files.mjs'
import { directory } from './trees.mjs'
import { conflict, exact } from './operations.mjs'

export const digest = (x) => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x)

// Reads must not create an empty .playbook or turn a corrupt record into an empty one.
// Writes run inside the caller's project lock and still check for external replacement.
export function localRecord(root, parts, label, validate) {
  const location = ['.playbook', ...parts]
  const parent = location.slice(0, -1)
  function read() {
    try {
      if (!stat(directory(root, parent))) return { revision: null }
      const file = resolve(root, location)
      const identity = fileIdentity(stat(file))
      if (!identity) return { revision: null }
      const bytes = fs.readFileSync(file, { flag: fs.constants.O_NOFOLLOW | fs.constants.O_RDONLY })
      conflict(fileIdentity(stat(file)) === identity)
      const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
      validate(value)
      const checksum = hash(bytes)
      return { value, identity, checksum, revision: hash(identity + checksum) }
    } catch {
      check(false, label + '不可读或已损坏，请核对本机记录后重试。', 409)
    }
  }
  function write(previous, value) {
    validate(value)
    const bytes = JSON.stringify(value)
    atomic(resolve(root, location, true), bytes, previous.checksum, previous.identity)
    const saved = read()
    conflict(saved.checksum === hash(bytes), label + '写后校验失败，请重新核对。')
    return saved
  }
  return { read, write }
}

export function scoped(libraryId, keys, handle) {
  return (input) => {
    exact(input, ['libraryId', ...keys])
    conflict(input.libraryId === libraryId, '资料库已切换，请重新打开。')
    return handle(input)
  }
}
