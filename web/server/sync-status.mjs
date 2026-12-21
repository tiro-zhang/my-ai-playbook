import fs from 'node:fs'
import { setImmediate as yieldTurn } from 'node:timers/promises'
import { join } from 'node:path'
import { hash, check, stat } from './files.mjs'
import { directory, inventory } from './trees.mjs'
import { conflict, locked, message, exact } from './operations.mjs'
import { localRecord, digest, scoped } from './local-record.mjs'
import { isSlug } from './skill-header.mjs'
import { assetPath, pack, comparable } from './skill-packages.mjs'
import { diskOwner } from './version-content.mjs'
import { pending } from './publish-package.mjs'
import { identity, workDir } from './skill-tools.mjs'
import { linkTarget } from './skill-inventory.mjs'

const slot = (tool) => hash(tool.path)
const grant = (tool) =>
  hash(JSON.stringify([tool.id, tool.path, tool.stamp, tool.grant, tool.write]))
const usable = (t) => t.enabled && t.active
const keyOf = (row) => row.slot + '/' + row.name
const matched = ['same', 'local', 'remote', 'conflict', 'unknown', 'missing', 'uncollected']
const problems = ['offline', 'error', 'blocked', 'pending', 'stale']
const states = [...matched, ...problems, 'unchecked', 'empty']
const attempted = ['created', 'updated', 'skipped', 'failed', 'blocked', 'conflict', 'other']
const corrupt = '同步状态记录无效'

export function direction(local, tool, base) {
  if (local === tool) return 'same'
  if (!base) return 'unknown'
  if (base === tool) return 'local'
  if (base === local) return 'remote'
  return 'conflict'
}

function validate(value, libraryId) {
  exact(value, ['libraryId', 'format', 'next', 'items'])
  check(
    value.libraryId === libraryId &&
      value.format === 1 &&
      Number.isSafeInteger(value.next) &&
      value.next >= 0 &&
      Array.isArray(value.items),
    corrupt,
  )
  const seen = new Set()
  for (const item of value.items) {
    exact(item, [
      'slot',
      'name',
      'tool',
      'aliases',
      'grant',
      'rootId',
      'asset',
      'at',
      'seq',
      'reason',
      'write',
      'state',
      'last',
      'base',
    ])
    const key = keyOf(item)
    check(
      !seen.has(key) &&
        digest(item.slot) &&
        (isSlug(item.name) || item.name === '') &&
        Number.isSafeInteger(item.seq) &&
        item.seq <= value.next &&
        typeof item.tool === 'string' &&
        digest(item.grant) &&
        Array.isArray(item.aliases) &&
        item.aliases.every((a) => typeof a.id === 'string' && digest(a.grant)) &&
        states.includes(item.state) &&
        [item.base, item.asset, item.rootId].every((d) => d === undefined || digest(d)) &&
        (item.at === undefined || Number.isFinite(item.at)) &&
        (item.reason === undefined || typeof item.reason === 'string'),
      corrupt,
    )
    if (matched.includes(item.state))
      check(
        item.last?.state === item.state && item.last.at === item.at && digest(item.rootId),
        corrupt,
      )
    if (item.state === 'same') check(digest(item.base) && item.base === item.last.local, corrupt)
    if (item.last) exact(item.last, ['state', 'at', 'local', 'asset', 'restored'])
    if (item.last)
      check(
        matched.includes(item.last.state) &&
          Number.isFinite(item.last.at) &&
          (!item.last.local || digest(item.last.local)) &&
          (!item.last.asset || digest(item.last.asset)),
        corrupt,
      )
    if (item.write) exact(item.write, ['state', 'at'])
    if (item.write)
      check(attempted.includes(item.write.state) && Number.isFinite(item.write.at), corrupt)
    seen.add(key)
  }
}

// Refresh yields between batches. Keep a lightweight identity check in memory until
// results are merged. It never reads the file bodies a second time or enters the log.
function watch(dir, name, tree) {
  if (!tree) return () => !stat(join(dir, name))
  const stamp = inventory(tree.path).version
  return () => inventory(tree.path).version === stamp
}

function personalPackages(root, db, checking = false) {
  const dir = directory(root, ['skills'])
  const names = stat(dir)
    ? fs
        .readdirSync(dir, { withFileTypes: true })
        .filter(
          (node) =>
            isSlug(node.name) && node.isDirectory() && stat(join(dir, node.name, 'SKILL.md')),
        )
        .map((n) => n.name)
    : []
  const cache = new Map()
  function get(name) {
    if (!cache.has(name)) {
      try {
        pending(dir, name)
        const tree = pack(dir, name, true)
        const data = tree
          ? {
              local: comparable(tree),
              ...db.history.identity(assetPath(name), diskOwner(stat(tree.path))),
            }
          : {}
        if (checking) data.unchanged = watch(dir, name, tree)
        cache.set(name, data)
      } catch (e) {
        cache.set(name, { error: message(e) })
      }
    }
    return cache.get(name)
  }
  return { names, get }
}

// A link only describes sharing when both the alias and the real directory were selected.
// The link is never followed to read a package or to obtain write permission.
function selectedGroups(registry, rows, sources, only, observed) {
  const groups = new Map()
  for (const id of sources) {
    const tool = registry.lookup(rows, id)
    const key = slot(tool)
    if (groups.has(key)) {
      groups.get(key).aliases.push(id)
      continue
    }
    const group = {
      slot: key,
      tool: id,
      grant: grant(tool),
      names: new Set(),
      aliases: [],
      links: new Map(),
      shared: new Map(),
    }
    groups.set(key, group)
    try {
      const dir = registry.root(rows, id)
      group.dir = dir
      if (!stat(dir)) {
        group.state = 'offline'
        group.reason = '目录不存在'
        continue
      }
      group.rootId = hash(identity(dir))
      for (const node of fs.readdirSync(dir, { withFileTypes: true })) {
        if (node.isDirectory() && workDir.test(node.name)) group.interrupted = true
        if (!isSlug(node.name) || (only && node.name !== only)) continue
        if (node.isDirectory() || node.isSymbolicLink()) group.names.add(node.name)
        if (node.isSymbolicLink()) {
          try {
            group.links.set(node.name, linkTarget(dir, node.name))
          } catch {
            group.links.set(node.name, null)
          }
        }
      }
    } catch (e) {
      group.state = 'error'
      group.reason = message(e)
    }
  }
  for (const group of groups.values()) {
    if (group.state) continue
    for (const id of [group.tool, ...group.aliases]) {
      if (!observed.has(id)) observed.set(id, new Map())
      const seen = observed.get(id)
      for (const [name, dest] of seen)
        if ((!only || only === name) && group.links.get(name) !== dest) seen.delete(name)
    }
    for (const [name, dest] of group.links) {
      const target = [...groups.values()].find(
        (g) => !g.state && g.names.has(name) && !g.links.has(name) && join(g.dir, name) === dest,
      )
      if (!target) continue
      if (!target.shared.has(name)) target.shared.set(name, [])
      for (const id of [group.tool, ...group.aliases]) {
        target.shared.get(name).push(id)
        observed.get(id).set(name, dest)
      }
      group.links.set(name, true)
    }
  }
  return [...groups.values()]
}

function inspectCopy(group, name, personal) {
  const { dir, rootId } = group
  if (group.state) return { state: group.state, reason: group.reason }
  try {
    if (name) pending(dir, name)
    else if (group.interrupted)
      return { state: 'pending', reason: '存在未完成的同步，请到工具目录核对。' }
    if (!name) return { state: 'empty' }
    if (group.links.has(name))
      return { state: 'blocked', reason: '目录为链接，未核对到已选的同名原件。' }
    const local = personal.get(name)
    if (local.error)
      return { state: local.error.includes('待恢复') ? 'pending' : 'blocked', reason: local.error }
    const other = pack(dir, name, true)
    conflict(hash(identity(dir)) === rootId, '工具目录已更换，请重新检查。')
    const unchangedTool = local.unchanged && watch(dir, name, other)
    const observation = { ...local, unchangedTool }
    if (!other && !local.local) return { ...observation, state: 'empty' }
    if (!other) return { ...observation, state: 'missing' }
    if (!local.local) return { ...observation, state: 'uncollected' }
    return { ...observation, remote: comparable(other) }
  } catch (e) {
    const reason = message(e)
    return { state: reason.includes('待恢复') ? 'pending' : e.code ? 'error' : 'blocked', reason }
  }
}

function checkRow(group, name, personal) {
  const { slot, tool, grant, rootId } = group
  const aliases = group.shared.get(name) ?? []
  const result = inspectCopy(group, name, personal)
  return { slot, name, tool, grant, rootId, aliases, ...result, at: Date.now() }
}

function merge(previous, result, seq, tools) {
  const {
    slot: location,
    name,
    tool,
    aliases,
    grant: permission,
    rootId,
    asset,
    local,
    remote,
    at,
    reason,
    write,
  } = result
  const row = {
    slot: location,
    name,
    tool,
    aliases,
    grant: permission,
    rootId,
    asset,
    at,
    seq,
    reason,
    write: write ?? previous?.write,
  }
  // The baseline belongs to the physical copy. Reordering two authorized readers
  // cannot change it. A revoked reader cannot lend its old evidence to a new grant.
  const authorized =
    previous &&
    tools.some(
      (t) =>
        t.id === previous.tool && usable(t) && grant(t) === previous.grant && slot(t) === location,
    )
  const sameTarget = authorized && previous.rootId === rootId && previous.asset === asset
  const base = sameTarget ? previous?.base : undefined
  row.state = result.state ?? direction(local, remote, base)
  if (matched.includes(row.state)) {
    row.last = { state: row.state, at, local, asset, restored: result.restored }
    row.base = row.state === 'same' ? local : local && remote ? base : undefined
  } else if (previous && row.state !== 'empty') {
    row.last = previous.last
    // A failed read or a skipped transfer gives no new evidence about either side.
    if (row.state !== 'offline' && authorized && (!rootId || rootId === previous.rootId)) {
      row.base = previous.base
      row.asset = previous.asset
      row.rootId = previous.rootId
    }
  }
  return row
}

// Status and health queries only inspect the local library and saved settings.
export function syncStatus(root, db, registry, observed) {
  const libraryId = hash(root)
  const records = localRecord(root, ['skill-sync-status.json'], '同步状态', (value) =>
    validate(value, libraryId),
  )
  const read = () => {
    const prior = records.read()
    const data = prior.value ?? { libraryId, format: 1, next: 0, items: [] }
    return { prior, data }
  }
  function update(fn) {
    const { prior, data } = read()
    const result = fn(data)
    records.write(prior, data)
    return result
  }
  const failedRecords = new Set()
  function validAliases(row, tools) {
    return (row?.aliases ?? []).flatMap((a) => {
      const tool = tools.find((t) => t.id === a.id)
      return tool && usable(tool) && grant(tool) === a.grant && slot(tool) !== row.slot
        ? [tool]
        : []
    })
  }
  // Saved links are hints only. The explicit publication preview will verify each
  // link again under its original grant and never write through that link.
  function linkedReaders(rows, target, name) {
    let data
    try {
      data = read().data
    } catch {
      return []
    }
    const map = new Map(data.items.map((row) => [keyOf(row), row]))
    const row = map.get(slot(target) + '/' + name)
    return validAliases(row, rows)
      .filter((t) => (map.get(slot(t) + '/' + name)?.seq ?? 0) <= row.seq)
      .map((t) => t.id)
  }
  function save(data, seq, results, tools, sources = []) {
    const map = new Map(data.items.map((row) => [keyOf(row), row]))
    for (const r of results) {
      const key = keyOf(r)
      const old = map.get(key)
      if (old?.seq > seq) continue
      const previous = validAliases(old, tools).filter(
        (t) => !sources.includes(t.id) && (map.get(slot(t) + '/' + r.name)?.seq ?? 0) <= old.seq,
      )
      const links = [...new Set([...(r.aliases ?? []), ...previous.map((t) => t.id)])]
      const aliases = links.map((id) => ({ id, grant: grant(tools.find((t) => t.id === id)) }))
      // Keep a sequence marker when both copies disappeared. A late older response
      // cannot revive the retired observation or establish a baseline for a new copy.
      map.set(key, merge(old, { ...r, aliases }, seq, tools))
    }
    data.items = [...map.values()]
  }
  function select(path) {
    if (path === undefined) return
    const name = typeof path === 'string' && path.split('/')[1]
    check(isSlug(name) && assetPath(name) === path, '请选择个人 Skill')
    return name
  }
  function status({ path }, checkLocal = true) {
    const only = select(path)
    const { data } = read()
    const tools = registry.rows()
    const personal = personalPackages(root, db)
    const slots = new Map()
    for (const t of tools) {
      const key = slot(t)
      if (!slots.has(key)) slots.set(key, [])
      slots.get(key).push(t)
    }
    const map = new Map(data.items.map((item) => [keyOf(item), item]))
    const names = new Set(only ? [only] : personal.names)
    if (!only)
      for (const item of data.items)
        if (item.name && item.state !== 'empty' && slots.has(item.slot)) names.add(item.name)
    const items = []
    const shares = new Map()
    for (const item of data.items) {
      if (!slots.has(item.slot)) continue
      for (const tool of validAliases(item, tools)) {
        const key = slot(tool) + '/' + item.name
        if (!shares.has(key) || shares.get(key).seq < item.seq) shares.set(key, item)
      }
    }
    for (const [location, group] of slots) {
      const fallback = group.find(usable) ?? group[0]
      for (const name of names) {
        const key = location + '/' + name
        const saved = map.get(key)?.state === 'empty' ? undefined : map.get(key)
        const shared = shares.get(key)
        if (shared && (!saved || shared.seq >= saved.seq)) continue
        if (!saved && (!personal.names.includes(name) || !usable(fallback))) continue
        const primary = group.find((t) => t.id === saved?.tool) ?? fallback
        const aliases = validAliases(saved, tools)
          .filter((tool) => {
            const target = slot(tool) + '/' + name
            return (map.get(target)?.seq ?? 0) <= saved.seq && shares.get(target) === saved
          })
          .map((t) => t.id)
        const toolIds = [...new Set([primary.id, ...aliases, ...group.map((t) => t.id)])]
        let state = saved?.state ?? 'unchecked'
        let reason = saved?.reason
        if (failedRecords.has(key)) {
          state = 'stale'
          reason = '上次状态记录未能保存，请重新检查。'
        } else if (saved && (!usable(primary) || grant(primary) !== saved.grant)) {
          state = 'stale'
          reason = '工具设置或授权已变化，请重新核对。'
        } else if (checkLocal && saved && matched.includes(state)) {
          const now = personal.get(name)
          if (
            now.error ||
            now.local !== saved.last?.local ||
            now.asset !== saved.last?.asset ||
            now.restored !== saved.last?.restored
          ) {
            state = 'stale'
            reason = now.error ?? '库内内容或身份已变化，请重新检查。'
          }
        }
        items.push({
          name,
          key,
          tool: primary.id,
          toolIds,
          location: primary.path,
          state,
          reason,
          at: saved?.at,
          last: saved?.last && { state: saved.last.state, at: saved.last.at },
          write: saved?.write,
          personal: personal.names.includes(name),
        })
      }
    }
    const scopes = data.items
      .filter((row) => !only && !row.name && slots.has(row.slot))
      .map((row) => ({
        tool: row.tool,
        state: row.state,
        at: row.at,
        reason: row.reason,
      }))
    return { items, scopes }
  }
  async function refresh({ sources, revision, path }) {
    const only = select(path)
    check(
      Array.isArray(sources) &&
        sources.length &&
        sources.every((id) => typeof id === 'string') &&
        new Set(sources).size === sources.length &&
        typeof revision === 'string',
      '请选择要检查的工具',
    )
    const rows = registry.rows(revision)
    for (const id of sources) registry.lookup(rows, id)
    const personal = personalPackages(root, db, true)
    if (only) conflict(personal.names.includes(only), '个人 Skill 已移走，请重新读取。')
    const { seq, prior } = locked(root, () =>
      update((data) => ({ seq: ++data.next, prior: data.items })),
    )
    const groups = selectedGroups(registry, rows, sources, only, observed)
    const results = []
    for (const group of groups) {
      const names = only
        ? [only]
        : new Set([
            ...personal.names,
            ...group.names,
            ...prior.filter((r) => r.slot === group.slot && r.name).map((r) => r.name),
          ])
      if (!only) results.push(checkRow(group, '', personal))
      for (const name of names) {
        if (group.links.get(name) === true) continue
        if (results.length % 8 === 0) await yieldTurn()
        results.push(checkRow(group, name, personal))
      }
    }
    const config = registry.rows(revision)
    const changedRoots = new Set()
    const localOK = new Map()
    for (const group of groups) {
      if (group.state) continue
      const tool = registry.lookup(config, group.tool)
      conflict(group.grant === grant(tool))
      try {
        conflict(hash(identity(registry.root(config, tool.id))) === group.rootId)
      } catch {
        changedRoots.add(group.slot)
      }
    }
    for (const result of results) {
      try {
        conflict(!changedRoots.has(result.slot))
        if (!result.unchanged) continue
        if (!localOK.has(result.name)) {
          directory(root, ['skills'])
          localOK.set(result.name, result.unchanged())
        }
        conflict(localOK.get(result.name) && result.unchangedTool())
        for (const id of result.aliases) {
          const link = registry.root(config, id)
          conflict(
            linkTarget(link, result.name) === join(registry.root(config, result.tool), result.name),
          )
        }
      } catch {
        result.state = 'stale'
        result.reason = '检查期间内容、目录或共享关系发生变化，请重新检查。'
        result.aliases = []
      }
    }
    locked(root, () => {
      registry.rows(revision)
      update((data) => save(data, seq, results, config, sources))
      for (const r of results) failedRecords.delete(keyOf(r))
    })
    return status({ path })
  }

  // No preview, scan or cancellation enters this path. Re-read both sides of a
  // successful personal transfer. Report bookkeeping failures independently.
  function afterWrite(item, result) {
    if (item.origin && item.to === 'library') return
    const id = item.to === 'library' ? item.root : item.to
    const success = ['created', 'updated'].includes(result.status)
    let key
    try {
      locked(root, () => {
        const rows = registry.rows()
        const tool = rows.find((t) => t.id === id)
        if (!tool) return
        const write = { state: success && item.origin ? 'other' : result.status, at: Date.now() }
        const target = { slot: slot(tool), name: item.name, tool: id, grant: grant(tool) }
        key = keyOf(target)
        let observation
        if (success && !item.origin) {
          const dir = registry.root(rows, id)
          const group = {
            ...target,
            dir,
            rootId: hash(identity(dir)),
            shared: new Map(),
            links: new Map(),
          }
          observation = checkRow(group, item.name, personalPackages(root, db))
          if (observation.local && observation.local === observation.remote) result.checked = true
          else
            result.warning = [result.warning, '文件已写入，两端未确认一致，请重新检查。']
              .filter(Boolean)
              .join(' ')
        }
        update((data) => {
          const old = data.items.find((row) => keyOf(row) === keyOf(target))
          const attempt = observation ?? {
            ...target,
            state: 'stale',
            at: old?.at,
            reason: success
              ? '第三方版本已写入，请重新核对个人副本。'
              : write.state === 'skipped'
                ? '本次跳过，未确认一致。'
                : '本次写入未完成，请重新预览。',
          }
          save(data, ++data.next, [{ ...attempt, write }], rows)
        })
        failedRecords.delete(key)
      })
    } catch {
      if (key) failedRecords.add(key)
      const reason = success
        ? '文件已写入，同步状态未能保存，请重新检查，勿重复提交。'
        : '未能更新同步状态，请核对本机记录。'
      result.warning = [result.warning, reason].filter(Boolean).join(' ')
    }
  }
  return {
    status: scoped(libraryId, ['path'], status),
    refresh: scoped(libraryId, ['sources', 'revision', 'path'], refresh),
    impact: (path) => status({ path }, false).items,
    afterWrite,
    linkedReaders,
  }
}
