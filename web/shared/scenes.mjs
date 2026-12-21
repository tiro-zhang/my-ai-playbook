import { unique } from './markdown.mjs'
import { kinds } from './materials.mjs'

export const sceneKey = (name) => name.trim().toLowerCase()
export const sceneLabel = (name) =>
  name === '全部场景' || name === '未设场景' ? '场景 · ' + name : name

export function catalog(notes, presets, { custom, order }, savedScenes = []) {
  const entries = new Map(),
    seen = new Set()
  let unassigned = 0
  function entry(name) {
    const key = sceneKey(name)
    if (!entries.has(key)) entries.set(key, { name, count: 0, custom: false })
    return entries.get(key)
  }
  presets.forEach(entry)
  for (const name of custom) entry(name).custom = true
  for (const note of notes) {
    if (!kinds.includes(note.path.split('/')[0]) || seen.has(note.path)) continue
    seen.add(note.path)
    const names = unique(note.info.scenes)
    if (!names.length) unassigned++
    for (const name of names) entry(name).count++
  }
  // Keep empty scenes with saved tasks sortable without counting them as assets.
  savedScenes.forEach(entry)
  const rank = new Map(order.map((name, i) => [sceneKey(name), i]))
  const index = (item) => rank.get(sceneKey(item.name)) ?? order.length
  const scenes = [...entries.values()].sort(
    (a, b) =>
      index(a) - index(b) ||
      b.count - a.count ||
      a.name.localeCompare(b.name, 'zh-CN') ||
      a.name.localeCompare(b.name),
  )
  return { scenes, unassigned, total: seen.size }
}

export function matchesScene(note, selected, unassigned) {
  if (!unassigned && !selected?.length) return true
  if (!kinds.includes(note.path.split('/')[0])) return false
  const names = note.info.scenes.map(sceneKey)
  return unassigned ? !names.length : selected.some((name) => names.includes(sceneKey(name)))
}

// Multi-value inputs keep the existing separators. Quote a single candidate
// containing one of them, including the value inserted by a datalist.
export function facetValue(value) {
  return /[,，、"]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value
}

export function parseValues(text) {
  const fields = []
  // A quote delimits a value only when the entire field is quoted.
  const cell = /[,，、]\s*(?:"((?:[^"]|"")*)"\s*(?=[,，、]|$)|([^,，、]*))/g
  for (const [, quoted, plain] of (',' + text).matchAll(cell))
    fields.push(quoted === undefined ? plain : quoted.replaceAll('""', '"'))
  return unique(fields)
}
