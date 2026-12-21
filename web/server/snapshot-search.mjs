import { check, hash } from './files.mjs'
import { exact, conflict } from './operations.mjs'
import { searchQueue, validateQuery } from './search-queue.mjs'

export function snapshotSearch(root) {
  const queue = searchQueue(new URL('./snapshot-scan.mjs', import.meta.url))
  async function search(input, response) {
    exact(input, ['libraryId', 'source', 'query', 'category', 'cursor'])
    const { libraryId, source, query, category, cursor } = input
    conflict(libraryId === hash(root), '资料库已变化，请刷新后重新检索')
    check(source === 'plugins' || source === 'collection', '请选择查找来源')
    check(
      category === undefined ||
        (source === 'plugins' && typeof category === 'string' && category.length <= 48),
      '插件分类无效',
    )
    validateQuery(query)
    const key = hash(JSON.stringify([libraryId, source, query, category]))
    const page = await queue.run(key, { root, source, query, category }, cursor, response)
    for (const hit of page.items)
      for (const evidence of hit.evidence)
        if (evidence.more) evidence.more = queue.more(key, evidence.more)
    return page
  }
  return { search, close: queue.close }
}
