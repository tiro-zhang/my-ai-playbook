import { check, hash } from './files.mjs'
import { notePath } from './library.mjs'
import { exact } from './operations.mjs'
import { searchQueue, validateQuery } from './search-queue.mjs'

export function skillDocumentSearch(root) {
  const queue = searchQueue(new URL('./document-scan.mjs', import.meta.url))
  async function search(input, response) {
    exact(input, ['query', 'items', 'cursor'])
    const { query, items, cursor } = input
    validateQuery(query)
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
    const result = await queue.run(key, { root, items, query }, cursor, response)
    for (const doc of result.documents) if (doc.more) doc.more = queue.more(key, doc.more)
    return result
  }
  return { search, close: queue.close }
}
