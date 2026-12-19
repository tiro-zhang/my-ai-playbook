import fs from 'node:fs'
import { join, resolve } from 'node:path'
import { check, stat } from './files.mjs'
import { exact, message } from './operations.mjs'
import { compare, pack, personalName, verifyPersonal } from './skill-packages.mjs'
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
  exact(input, ['direction', 'sources', 'target', 'inventory', 'revision', 'personal'])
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
  const only = input.personal !== undefined ? personalName(input.personal) : undefined
  if (only) {
    check(incoming && input.inventory === true && sources?.length, '请选择要核对的工具')
    verifyPersonal(input.personal, pack(roots('library'), only), db)
  }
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
    // A link-only scan is inconclusive. Keep confirmed readers of an unchanged
    // link, including readers of other packages outside this check's scope.
    if (root !== to) {
      const linkedNames = new Set(nodes.filter((n) => n.isSymbolicLink()).map((n) => n.name))
      for (const id of ids) {
        const prior = observed.get(id)
        if (!prior) continue
        for (const name of prior.keys()) {
          if ((!only || name === only) && !linkedNames.has(name)) prior.delete(name)
        }
      }
    }
    for (const node of nodes) {
      const name = node.name
      if (only && name !== only) continue
      if (workDir.test(name) && node.isDirectory()) pending.push({ root, path: name })
      if (name.startsWith('.')) continue
      if (origins.includes(root) && ids.includes('dsh') && node.isFile() && name.endsWith('.md'))
        items.push(blocked(root, name, to, '暂不支持 DSH 单文件格式'))
      if (node.isSymbolicLink() && origins.includes(root)) {
        links.push({ ids, dir, name })
        continue
      }
      if (!node.isDirectory()) {
        if (only && origins.includes(root)) items.push(blocked(root, name, to, '同名位置不是目录'))
        continue
      }
      try {
        if (!stat(join(dir, name, 'SKILL.md'))) {
          if (only && origins.includes(root)) items.push(blocked(root, name, to, '缺少 SKILL.md'))
          continue
        }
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
        const { view, target } = compare(roots, db, { root, name, to }, listings)
        if (only) verifyPersonal(input.personal, target, db)
        view.aliases = ids.slice(1)
        items.push(view)
        known.set(join(dir, name), view)
      } catch (error) {
        if (origins.includes(root)) items.push(blocked(root, name, to, message(error)))
      }
    }
  }
  for (const { ids, dir, name } of links) {
    let dest
    try {
      dest = linkTarget(dir, name)
    } catch {}
    const item = known.get(dest)
    for (const id of ids) {
      if (item && item.name === name && item.root !== 'library') {
        item.aliases.push(id)
        if (!observed.has(id)) observed.set(id, new Map())
        observed.get(id).set(name, dest)
      } else {
        const prior = observed.get(id)
        if (dest && prior?.get(name) !== dest) prior?.delete(name)
        items.push(blocked(id, name, to, '目录为链接，未核对到已选的同名原件'))
      }
    }
  }
  if (only) verifyPersonal(input.personal, pack(roots('library'), only), db)
  return { items, errors, pending, library, scannedAt: Date.now() }
}
