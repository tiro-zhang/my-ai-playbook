import fs from 'node:fs'
import { join, resolve } from 'node:path'
import { check, stat } from './files.mjs'
import { exact, message } from './operations.mjs'
import { compare, pack } from './skill-packages.mjs'
import { summary } from './trees.mjs'

import { workDir } from './skill-tools.mjs'
const blocked = (root, name, to, error) => ({
  id: root + '/' + name,
  root,
  name,
  to,
  status: 'blocked',
  error,
  entries: [],
  changes: [],
})

// Match text only. A relative link may climb from its parent, never descend
// into an unverified directory and then use ".." to escape it.
export function linkTarget(dir, name) {
  const raw = fs.readlinkSync(join(dir, name))
  let descending = false
  for (const part of raw.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') {
      if (descending) return null
    } else descending = true
  }
  return resolve(dir, raw)
}

export function inventory(registry, db, observed, input) {
  exact(input, ['direction', 'sources', 'target', 'inventory', 'revision'])
  const rows = registry.rows(input.revision)
  const { direction = 'import', sources, target } = input
  const incoming = direction === 'import'
  check(incoming || direction === 'export', '请选择收录或导出')
  const to = incoming ? 'library' : (target ?? 'codex')
  const origins = incoming ? (sources ?? ['codex', 'agents']) : ['library']
  check(
    Array.isArray(origins) &&
      origins.length &&
      (incoming ? !target || target === 'library' : !sources),
    '请选择允许扫描的来源',
  )
  if (incoming) for (const id of origins) registry.lookup(rows, id)
  else if (!input.inventory || target !== undefined) registry.lookup(rows, to, true)
  const roots = (id) => registry.root(rows, id)
  const items = [],
    errors = [],
    pending = [],
    library = [],
    links = [],
    listings = new Map(),
    groups = new Map()
  const known = new Map()
  for (const id of new Set(!incoming && input.inventory ? origins : [...origins, to])) {
    try {
      const dir = roots(id)
      if (groups.has(dir)) {
        groups.get(dir).ids.push(id)
        continue
      }
      if (!stat(dir)) {
        if (origins.includes(id) && id !== 'library') errors.push({ root: id, error: '目录不存在' })
        continue
      }
      const nodes = fs
        .readdirSync(dir, { withFileTypes: true })
        .sort((a, b) => a.name.localeCompare(b.name))
      groups.set(dir, { ids: [id], nodes })
      listings.set(
        dir,
        nodes.map((n) => n.name),
      )
    } catch (error) {
      errors.push({ root: id, error: message(error) })
    }
  }
  for (const [dir, { ids, nodes }] of groups) {
    const root = ids[0]
    if (root !== to) for (const id of ids) observed.delete(id)
    for (const node of nodes) {
      const name = node.name
      if (workDir.test(name) && node.isDirectory()) pending.push({ root, path: name })
      if (name.startsWith('.')) continue
      if (origins.includes(root) && ids.includes('dsh') && node.isFile() && name.endsWith('.md'))
        items.push(blocked(root, name, to, '暂不支持 DSH 单文件格式'))
      if (node.isSymbolicLink() && origins.includes(root)) {
        links.push({ root, dir, name })
        continue
      }
      if (!node.isDirectory()) continue
      try {
        if (!stat(join(dir, name, 'SKILL.md'))) continue
        if (root === 'library' && input.inventory) {
          const source = pack(dir, name, false, listings)
          library.push(name)
          if (!incoming) {
            items.push({
              root,
              name,
              id: root + '/' + name,
              to,
              description: source.description || '未填写',
              ...summary(source.entries),
              entries: source.entries,
              changes: [],
              status: 'new',
            })
            continue
          }
        }
        if (!origins.includes(root)) continue
        const { view } = compare(roots, db, { root, name, to }, listings)
        view.aliases = ids.slice(1)
        items.push(view)
        known.set(join(dir, name), view)
      } catch (error) {
        if (origins.includes(root)) items.push(blocked(root, name, to, message(error)))
      }
    }
  }
  for (const { root, dir, name } of links) {
    try {
      const dest = linkTarget(dir, name)
      const item = known.get(dest)
      if (item && item.name === name && item.root !== 'library') {
        item.aliases.push(root)
        if (!observed.has(root)) observed.set(root, new Map())
        observed.get(root).set(name, dest)
        continue
      }
    } catch {}
    items.push(blocked(root, name, to, '目录为链接，未核对到已选的同名原件'))
  }
  return { items, errors, pending, library, scannedAt: Date.now() }
}
