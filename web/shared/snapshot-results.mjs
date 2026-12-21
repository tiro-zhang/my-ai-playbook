// One key for a versioned entry, another for all versions of the same origin.
// The plugin view additionally joins sibling evidence *after* matching.
export const entryId = (hit) => JSON.stringify([hit.id, hit.entry])
export const originId = (hit) => JSON.stringify([hit.key, hit.name, hit.entry])
const stable = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
function compare(a, b) {
  return (
    a.tier - b.tier ||
    b.score - a.score ||
    stable(b.saved, a.saved) ||
    stable(entryId(a), entryId(b))
  )
}

export function mergeSnapshotHits(previous, incoming) {
  const items = new Map(previous.map((hit) => [entryId(hit), hit]))
  for (const hit of incoming) {
    const key = entryId(hit)
    const prior = items.get(key)
    if (!prior) {
      items.set(key, hit)
      continue
    }
    if (prior.stamp !== hit.stamp) throw Error('内容已变化，请重新检索')
    const evidence = [...prior.evidence]
    for (const part of hit.evidence) {
      const index = evidence.findIndex((e) => e.file === part.file && e.label === part.label)
      if (index < 0) evidence.push(part)
      else if (part.positions) {
        const old = evidence[index]
        const end = old.positions.at(-1).offset
        if (part.positions[0].offset > end)
          evidence[index] = { ...part, positions: [...old.positions, ...part.positions] }
      }
    }
    items.set(key, { ...prior, evidence })
  }
  return [...items.values()]
}

function parents(items) {
  const versions = new Map()
  for (const item of items) {
    if (!versions.has(item.id)) versions.set(item.id, [])
    versions.get(item.id).push(item)
  }
  return [...versions.values()].map((matches) => {
    const best = matches.sort(compare)[0]
    return {
      ...best,
      entry: '',
      title: best.name,
      members: matches.filter((m) => m.entry).map((m) => m.title),
      evidence: matches.flatMap((m) =>
        m.evidence.map((e) => ({ ...e, member: m.entry ? m.title : undefined, entry: m.entry })),
      ),
    }
  })
}

export function groupSnapshots(items, view = 'all') {
  const rows =
    view === 'plugins'
      ? parents(items)
      : view === 'skills'
        ? items.filter((hit) => hit.entry)
        : [...items]
  const groups = new Map()
  for (const hit of rows.sort(compare)) {
    const key = originId(hit)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(hit)
  }
  return [...groups.values()]
}
