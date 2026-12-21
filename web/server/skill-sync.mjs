import { homedir } from 'node:os'
import { join, dirname } from 'node:path'
import { check, stat, hash } from './files.mjs'
import { plans, exact, locked, message, conflict, execute } from './operations.mjs'
import { pending, publishPackage } from './publish-package.mjs'
import { compare, fileDiff, pack, personalName, verifyPersonal } from './skill-packages.mjs'
import { skillTools, identity } from './skill-tools.mjs'
import { inventory, linkTarget } from './skill-inventory.mjs'
import { isSlug } from './skill-header.mjs'
import { syncStatus } from './sync-status.mjs'

function location(dir) {
  let base = dir
  while (!stat(base)) base = dirname(base)
  return [base, identity(base)].join(':')
}

export function skillSync(project, db, home = homedir(), collection, plugins) {
  const registry = skillTools(project, home),
    observed = new Map()
  const scan = (input) => inventory(registry, db, observed, input)
  const tracking = syncStatus(project, db, registry, observed)
  const { status, refresh, impact } = tracking

  const { tools, toolPreview, toolCommit, toolCancel } = registry
  return {
    scan,
    status,
    refresh,
    impact,
    ...(plugins
      ? { extract: transfers(project, db, registry, observed, tracking, plugins, true) }
      : {}),
    ...transfers(project, db, registry, observed, tracking),
    ...(collection
      ? { use: transfers(project, db, registry, observed, tracking, collection) }
      : {}),
    tools,
    toolPreview,
    toolCommit,
    toolCancel,
  }
}

function transfers(project, db, registry, observed, tracking, collection, extract = false) {
  const tokens = plans()
  function inspect(item, own) {
    const rows = registry.rows()
    const origin = collection && collection.source(item.origin.id, item.name, item.origin.version)
    const roots = (id) => (collection && id === 'collection' ? origin : registry.root(rows, id))
    const { root, name, to, targets } = item
    const incoming = to === 'library'
    const source = roots(root),
      dest = roots(to)
    const selected = incoming
      ? collection
        ? [item.origin]
        : [registry.lookup(rows, root)]
      : targets.map((id) => registry.lookup(rows, id, true))
    if (!incoming) for (const t of selected) conflict(roots(t.id) === dest)
    const related = incoming ? [] : rows.filter((t) => t.path === selected[0].path)
    const linked = []
    if (!incoming) {
      const readers = new Set(tracking.linkedReaders(rows, selected[0], name))
      for (const [id, links] of observed) if (links.get(name) === join(dest, name)) readers.add(id)
      for (const id of readers) {
        const reader = rows.find((t) => t.id === id && t.active && t.enabled)
        if (!reader) continue
        const dir = roots(id)
        conflict(
          stat(join(dir, name))?.isSymbolicLink() && linkTarget(dir, name) === join(dest, name),
          '共享关系已变化，请重新扫描',
        )
        linked.push(reader)
      }
    }
    const live = compare(roots, db, item)
    if (item.personal) verifyPersonal(item.personal, live.source, db)
    pending(dest, name, own)
    if (related.some((t) => t.id === 'dsh'))
      check(live.source.description, 'DeepSeek Harness 需要非空的 description')
    const common = related.some((t) => t.id === 'agents')
    const shared = related.length > 1 || linked.length > 0 || common
    const view = live.view
    Object.assign(view, {
      id: item.id,
      targets,
      shared,
      related: [...related, ...linked].map((t) => t.label),
      common,
      missing: !stat(dest),
      excluded: item.excluded,
      ack: item.ack,
      overwrite: item.overwrite,
    })
    if (item.excluded || (shared && !item.ack)) view.action = 'skip'
    const version = hash(
      JSON.stringify([live.version, item.origin, identity(source), selected, related, linked]),
    )
    return { ...live, version, location: location(dest) }
  }

  function preview(input) {
    exact(input, [
      'direction',
      'target',
      'targets',
      'items',
      'previous',
      'revision',
      ...(collection ? ['origin'] : ['personal']),
    ])
    if (collection) {
      exact(input.origin, ['id', 'version'])
      check(
        typeof input.origin.id === 'string' && typeof input.origin.version === 'string',
        '收藏来源无效',
      )
    }
    const { direction, target, targets, items, previous, personal } = input
    if (extract) check(direction === 'import', '插件中的 Skill 只能提取到个人库')
    const incoming = direction === 'import',
      multi = targets !== undefined
    check(incoming || direction === 'export', '方向无效')
    check(
      !multi || (!incoming && target === undefined && Array.isArray(targets) && targets.length),
      '请选择允许的目标',
    )
    check(!incoming || !target || target === 'library', '收录目标无效')
    check(Array.isArray(items) && items.length, '请先选择 Skill')
    const rows = registry.rows(input.revision)
    const chosen = multi ? targets : [target ?? 'codex']
    if (!incoming) for (const id of chosen) registry.lookup(rows, id, true)
    const prior = previous && tokens.take({ token: previous })
    if (prior)
      conflict(
        prior.personal?.path === personal?.path &&
          prior.personal?.revision === personal?.revision &&
          prior.personal?.packageVersion === personal?.packageVersion,
        '来源范围已变化，请重新预览',
      )
    if (personal !== undefined) {
      const name = personalName(personal)
      check(
        multi && !incoming && items.every((row) => row?.name === name && row.root === 'library'),
        '详情仅可同步当前个人 Skill，请选择写入目标',
      )
      verifyPersonal(personal, pack(registry.root(rows, 'library'), name), db)
    }
    const seen = new Set(),
      views = [],
      planned = []
    for (const row of items) {
      exact(row, ['name', 'root', 'overwrite', 'ack', 'excluded', ...(multi ? ['targets'] : [])])
      const { name, root, overwrite = false, ack = false, excluded = false } = row
      check(
        isSlug(name) && [overwrite, ack, excluded].every((b) => typeof b === 'boolean'),
        '来源或包名无效',
      )
      if (collection) check(root === 'collection', '仅可使用开源收藏')
      else if (incoming) registry.lookup(rows, root)
      else check(root === 'library', '仅可分发库内包')
      const groups = new Map()
      if (incoming) groups.set('library', [])
      else {
        const subset = row.targets ?? chosen
        check(Array.isArray(subset) && subset.length, '请选择写入目标')
        for (const id of new Set(subset)) {
          check(chosen.includes(id), '超出本次目标')
          const tool = registry.lookup(rows, id, true)
          if (!groups.has(tool.path)) groups.set(tool.path, [])
          groups.get(tool.path).push(id)
        }
      }
      for (const [path, ids] of groups) {
        const to = ids[0] ?? 'library',
          key = path + '/' + name
        check(!seen.has(key), '同名 Skill 只能保留一个来源，请调整选择')
        seen.add(key)
        const id = root + '/' + name + (multi ? '/' + to : '')
        const choice = {
          ...(collection ? { origin: input.origin } : {}),
          ...(personal ? { personal } : {}),
          id,
          root,
          name,
          to,
          targets: ids,
          multi,
          overwrite,
          excluded,
          ack,
        }
        let live
        try {
          live = inspect(choice)
        } catch (error) {
          if (!multi) throw error
          const reason = message(error)
          views.push({ ...choice, action: 'skip', status: 'blocked', error: reason, changes: [] })
          planned.push({ ...choice, action: 'skip', error: reason })
          continue
        }
        const { view, version, location } = live
        if (prior) {
          const before = prior.items.find((i) => i.id === id)
          conflict(
            before?.version === version &&
              before.to === to &&
              before.location === location &&
              before.multi === multi,
          )
        }
        views.push(view)
        planned.push({ ...choice, version, location, action: view.action })
      }
    }
    if (prior) conflict(prior.items.length === planned.length)
    return { items: views, token: tokens.issue({ items: planned, personal }) }
  }

  function current(item, own) {
    try {
      const live = inspect(item, own)
      conflict(
        item.version === live.version &&
          item.location === live.location &&
          item.action === live.view.action,
      )
      return live
    } catch (error) {
      if (error.code && !['ENOENT', 'ENOTDIR', 'ELOOP'].includes(error.code)) throw error
      conflict(false, '来源、权限或目标已变化，请重新扫描')
    }
  }
  function diff(input) {
    exact(input, ['token', 'id', 'path'])
    const item = tokens.get(input.token).items.find((i) => i.id === input.id)
    check(item && !item.error, '不在本次选择中')
    return fileDiff(current(item), input.path)
  }

  function commit(input) {
    const items = tokens.take(input).items
    const created = new Map()
    const response = execute(items, (item) =>
      locked(project, () => {
        if (item.error) return { status: 'blocked', warning: item.error }
        const rows = registry.rows(),
          dir = registry.root(rows, item.to)
        if (created.has(dir)) item.location = created.get(dir)
        else if (item.to === 'library' && item.location === location(dirname(dir)))
          item.location = location(dir)
        current(item)
        if (item.action === 'skip') return { status: 'skipped' }
        if (!stat(dir)) {
          conflict(item.location === location(dir))
          registry.root(rows, item.to, true)
          item.location = location(dir)
          created.set(dir, item.location)
        }
        const origin = extract ? '插件提取' : collection ? '开源收藏' : '工具收录'
        return locked(dir, () =>
          publishPackage(project, db, item, current(item), dir, current, origin),
        )
      }),
    )
    response.results.forEach((result, i) => {
      tracking.afterWrite(items[i], result)
      if (items[i].multi) result.targets = items[i].targets
    })
    return response
  }
  return { preview, diff, commit, cancel: tokens.cancel }
}
