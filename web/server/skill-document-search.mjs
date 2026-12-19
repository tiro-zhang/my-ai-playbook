import { Worker } from 'node:worker_threads'
import { check, hash } from './files.mjs'
import { notePath } from './library.mjs'
import { conflict, exact, plans } from './operations.mjs'
import { terms } from '../shared/keywords.mjs'

export function skillDocumentSearch(root) {
  // The two read-only cursor pools are independent from all write confirmations.
  const pages = plans(),
    locations = plans(2048)
  const active = new Set(),
    waiting = new Set()
  function drain() {
    for (const job of waiting) {
      if (active.size >= 2) break
      waiting.delete(job)
      if (job.response.destroyed) {
        job.reject(Error('检索已取消'))
        continue
      }
      // Termination is asynchronous. Signal the scan before asking Node to interrupt it.
      const cancelled = new Uint8Array(new SharedArrayBuffer(1))
      let worker
      try {
        worker = new Worker(new URL('./document-scan.mjs', import.meta.url), {
          workerData: { ...job.data, cancelled },
          execArgv: [],
        })
      } catch (error) {
        job.reject(error)
        continue
      }
      const stop = () => {
        Atomics.store(cancelled, 0, 1)
        void worker.terminate()
      }
      active.add(stop)
      job.response.once('close', stop)
      let sent = false
      worker.once('message', (page) => {
        sent = true
        job.response.off('close', stop)
        job.resolve(page)
      })
      worker.once('error', (error) => {
        sent = true
        job.reject(error)
      })
      worker.once('exit', () => {
        job.response.off('close', stop)
        active.delete(stop)
        if (!sent) job.reject(Error('检索已中断'))
        drain()
      })
    }
  }
  async function search(input, response) {
    exact(input, ['query', 'items', 'cursor'])
    const { query, items, cursor } = input
    check(
      typeof query === 'string' &&
        query.trim() &&
        query.length <= 4096 &&
        terms(query).length <= 128,
      '请使用 1 至 128 个关键词，最多 4096 个字符',
    )
    check(
      Array.isArray(items) && items.length > 0 && items.length <= 32,
      '请选择 1 至 32 个个人 Skill',
    )
    const paths = new Set()
    for (const ref of items) {
      exact(ref, ['path', 'revision'])
      check(
        notePath(ref.path)[0] === 'skills' &&
          typeof ref.revision === 'string' &&
          ref.revision &&
          !paths.has(ref.path),
        '请核对个人 Skill 路径和版本',
      )
      paths.add(ref.path)
    }
    const key = hash(JSON.stringify([query, items.map(({ path, revision }) => [path, revision])]))
    let position
    if (cursor !== undefined) {
      check(typeof cursor === 'string', '无效的检索位置')
      const detail = cursor.startsWith('s:')
      const pool = detail ? locations : pages
      const token = detail ? cursor.slice(2) : cursor
      let match
      try {
        match = pool.get(token)
      } catch {
        conflict(false, '检索已过期，请重新检索')
      }
      conflict(match.key === key, '检索范围已变化，请重新检索')
      position = pool.take({ token }).position
    }
    check(waiting.size < 32, '查找较多，请稍后重新检索', 429)
    const result = await new Promise((resolve, reject) => {
      const job = { data: { root, items, query, cursor: position }, response, resolve, reject }
      const cancel = () => {
        if (waiting.delete(job)) reject(Error('检索已取消'))
      }
      response.once('close', cancel)
      waiting.add(job)
      drain()
    })
    check(!result.error, result.error, result.status)
    if (result.next) result.next = pages.issue({ key, position: result.next })
    for (const doc of result.documents)
      if (doc.more) doc.more = 's:' + locations.issue({ key, position: doc.more })
    return result
  }
  return {
    search,
    close() {
      for (const job of waiting) job.reject(Error('工作台已关闭'))
      waiting.clear()
      for (const stop of active) stop()
    },
  }
}
