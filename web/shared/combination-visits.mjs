export function combinationVisitsKey(libraryId) {
  return 'combination-visits-' + libraryId
}

export function readCombinationVisits(key, storage) {
  try {
    const target = storage || globalThis.localStorage
    const raw = JSON.parse(target.getItem(key) || '[]')
    if (!Array.isArray(raw)) return []
    const seen = new Set()
    return raw
      .filter((item) => {
        if (
          !item ||
          typeof item.id !== 'string' ||
          !item.id.trim() ||
          !Number.isFinite(item.time) ||
          seen.has(item.id)
        )
          return false
        seen.add(item.id)
        return true
      })
      .map(({ id, time }) => ({ id, time }))
      .sort((a, b) => b.time - a.time)
  } catch {
    return []
  }
}

export function rememberCombinationVisit(key, current, id, time = Date.now(), storage) {
  const next = [{ id, time }, ...current.filter((item) => item.id !== id)]
  try {
    const target = storage || globalThis.localStorage
    target.setItem(key, JSON.stringify(next))
  } catch {}
  return next
}

export function recentCombinations(visits, items) {
  const byId = new Map(items.map((item) => [item.id, item]))
  return visits.flatMap((visit) => byId.get(visit.id) || [])
}
