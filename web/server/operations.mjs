import fs from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { check, stat, hash } from './files.mjs'

export function message(error) {
  if (error.status) return error.message
  if (error.code === 'EEXIST' || error.code === 'ENOTEMPTY') return '目标已被占用，请重新核对'
  if (error.code === 'ENOENT') return '目录或文件不存在，请刷新后重试'
  if (error.code === 'EXDEV') return '无法跨文件系统移动，请核对存放位置'
  return '读写失败，请核对文件、目录权限和可用空间'
}

export function conflict(ok, reason = '内容或位置已变化，请重新预览') {
  check(ok, reason, 409)
}

// Synchronous, short-lived lock shared by separate localhost processes.
// The lock never lives inside a package and is not needed by read-only previews.
export function locked(root, run) {
  const file = join(tmpdir(), 'playbook-write-' + hash(fs.realpathSync(root)) + '.lock')
  const owner = JSON.stringify({ pid: process.pid, id: randomUUID() })
  try {
    fs.writeFileSync(file, owner, { flag: 'wx', mode: 0o600 })
  } catch (e) {
    if (e.code !== 'EEXIST') throw e
    const s = stat(file)
    if (s?.isFile() && s.nlink === 1 && s.size < 200 && s.uid === process.getuid?.()) {
      let pid
      try {
        pid = JSON.parse(fs.readFileSync(file, 'utf8')).pid
      } catch {}
      if (Number.isSafeInteger(pid) && pid > 0) {
        try {
          process.kill(pid, 0)
        } catch (err) {
          if (err.code === 'ESRCH' && stat(file)?.ino === s.ino) fs.unlinkSync(file)
        }
      }
    }
    conflict(false, '其他操作正在写入，请刷新后重试')
  }
  try {
    return run()
  } finally {
    fs.unlinkSync(file)
  }
}

export function exact(value, keys) {
  check(
    value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      Object.keys(value).every((key) => keys.includes(key)),
    '操作参数无效',
  )
}

// One-shot tokens are scoped to this service and channel, never reconstructed from a client plan.
export function plans(capacity = 64) {
  const cache = new Map()
  function get(token) {
    const plan = cache.get(token)
    conflict(plan && plan.expires > Date.now(), '预览已失效，请重新核对')
    return plan
  }
  return {
    issue(payload) {
      for (const [k, v] of cache) if (v.expires <= Date.now()) cache.delete(k)
      if (cache.size >= capacity) cache.delete(cache.keys().next().value)
      const token = randomUUID()
      cache.set(token, { ...payload, expires: Date.now() + 10 * 60 * 1000 })
      return token
    },
    get,
    take(input) {
      exact(input, ['token'])
      const plan = get(input.token)
      cache.delete(input.token)
      return plan
    },
    cancel(input) {
      exact(input, ['token'])
      cache.delete(input.token)
      return { cancelled: true }
    },
  }
}

// A failed item cannot roll back or repeat an already completed sibling.
export function execute(items, operation) {
  return {
    results: items.map((item) => {
      try {
        return { id: item.id, name: item.name, ...operation(item) }
      } catch (error) {
        return {
          id: item.id,
          name: item.name,
          status: error.status === 409 ? 'conflict' : 'failed',
          error: message(error),
        }
      }
    }),
  }
}
