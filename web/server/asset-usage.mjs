import { hash } from './files.mjs'
import { message } from './operations.mjs'

// Only direct, explicitly saved references participate in restoration and inspection.
export function references(tasks, libraryId, kind) {
  try {
    return tasks[kind + '/list']({ libraryId })
  } catch (e) {
    return { items: [], error: message(e) }
  }
}

export function usage(tasks, libraryId, toolImpact, path) {
  const pairs = references(tasks, libraryId, 'relationships')
  const sets = references(tasks, libraryId, 'combinations')
  const gaps = [pairs.error, sets.error].filter(Boolean)
  const relationships = []
  for (const pair of pairs.items) {
    if (pair.some((ref) => ref.path === path))
      relationships.push(pair.find((ref) => ref.path !== path).path)
  }
  const combinations = sets.items
    .filter((set) => [...set.materials, ...set.companions].some((ref) => ref.path === path))
    .map(({ id, name, scene }) => ({ id, name, scene }))
  let tools = []
  let unchecked = []
  if (path.startsWith('skills/')) {
    try {
      const copies = toolImpact(path)
      tools = copies.filter((row) => row.at || row.write)
      unchecked = copies.filter((row) => !row.at && !row.write).flatMap((row) => row.toolIds)
      if (!tools.length) gaps.push('未找到已核对的工具副本。')
    } catch {
      gaps.push('同步记录暂不可用，请重新检查。')
    }
  }
  const revision = hash(JSON.stringify([pairs.revision, sets.revision, tools, unchecked, gaps]))
  return { relationships, combinations, tools, unchecked, gaps, revision }
}
