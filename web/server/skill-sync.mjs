import fs from 'node:fs'
import { homedir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { check, stat, atomic, hash } from './files.mjs'
import { plans, exact, locked, message, conflict, execute } from './operations.mjs'
import { snapshot, moveFree, removeKnown, contentVersion } from './trees.mjs'
import {
  skillRoots,
  userRoots,
  imports,
  compare,
  copyPack,
  fileDiff,
  assetPath,
} from './skill-packages.mjs'
import { isSlug } from './skill-header.mjs'

function targetFor(direction, target) {
  check(direction === 'import' || direction === 'export', '请选择收录或导出')
  const to = direction === 'import' ? 'library' : (target ?? 'codex')
  check(
    direction === 'import' ? !target || target === 'library' : userRoots.includes(to),
    '目标目录不允许写入',
  )
  return to
}

export function skillSync(project, db, home = homedir()) {
  const roots = skillRoots(project, home)
  const tokens = plans()
  function scan(input) {
    exact(input, ['sources', 'direction', 'target'])
    const { direction = 'import', sources, target } = input
    const to = targetFor(direction, target)
    const origin = direction === 'import' ? (sources ?? userRoots) : ['library']
    check(
      Array.isArray(origin) &&
        origin.length &&
        (direction === 'import' ? origin.every((x) => imports.includes(x)) : !sources),
      '请选择允许扫描的来源',
    )
    const items = [],
      errors = [],
      pending = []
    for (const root of new Set([...origin, to])) {
      try {
        const dir = roots(root)
        if (!stat(dir) && (!origin.includes(root) || root === 'library')) continue
        const nodes = fs
          .readdirSync(dir, { withFileTypes: true })
          .sort((a, b) => a.name.localeCompare(b.name))
        for (const node of nodes) {
          const name = node.name
          if (/^\.playbook-sync-[a-f0-9-]{36}$/.test(name) && node.isDirectory()) {
            pending.push({ root, path: name })
            continue
          }
          if (
            !origin.includes(root) ||
            name.startsWith('.') ||
            (!node.isDirectory() && !node.isSymbolicLink())
          )
            continue
          try {
            check(node.isDirectory(), '目录为链接，已停用')
            if (!stat(join(dir, name, 'SKILL.md'))) continue
            items.push(compare(roots, db, { root, name, to }).view)
          } catch (error) {
            items.push({
              id: root + '/' + name,
              root,
              name,
              to,
              status: 'blocked',
              error: message(error),
              entries: [],
              changes: [],
            })
          }
        }
      } catch (error) {
        errors.push({ root, error: message(error) })
      }
    }
    return { items, errors, pending }
  }

  function preview(input) {
    exact(input, ['direction', 'target', 'items', 'previous'])
    const { direction, target, items, previous } = input
    const to = targetFor(direction, target)
    check(Array.isArray(items) && items.length, '请先选择 Skill')
    const seen = new Set()
    const choices = items.map((item) => {
      exact(item, ['name', 'root', 'overwrite'])
      const { root, name, overwrite = false } = item
      check(
        (direction === 'import' ? imports.includes(root) : root === 'library') &&
          isSlug(name) &&
          typeof overwrite === 'boolean',
        '来源或包名无效',
      )
      check(!seen.has(name), '同名 Skill 只能保留一个来源，请调整选择')
      seen.add(name)
      return { root, name, to, overwrite, id: root + '/' + name }
    })
    const prior = previous && tokens.take({ token: previous })
    const views = []
    const planned = choices.map((choice) => {
      const { view, version } = compare(roots, db, choice)
      if (prior) {
        const before = prior.items.find((row) => row.id === choice.id)
        conflict(before?.version === version && before.to === to)
      }
      views.push(view)
      return { ...choice, version, action: view.action }
    })
    return { items: views, token: tokens.issue({ items: planned }) }
  }

  function current(item) {
    let live
    try {
      live = compare(roots, db, item)
    } catch (error) {
      if (error.code && !['ENOENT', 'ENOTDIR', 'ELOOP'].includes(error.code)) throw error
      conflict(false, '来源或目标已变化，请重新扫描')
    }
    conflict(item.version === live.version)
    return live
  }
  function diff(input) {
    exact(input, ['token', 'id', 'path'])
    const item = tokens.get(input.token).items.find((i) => i.id === input.id)
    check(item, '不在本次选择中')
    return fileDiff(current(item), input.path)
  }

  function publish(item, live, dir) {
    const destination = join(dir, item.name)
    const id = '.playbook-sync-' + randomUUID()
    const work = join(dir, id)
    const staged = join(work, 'new'),
      backup = join(work, 'previous')
    const log = join(work, 'state.json')
    let journal
    function record(phase) {
      const next = JSON.stringify({ phase, name: item.name, target: item.to })
      atomic(log, next, journal && hash(journal))
      journal = next
    }
    const recovery = '请核对目标目录中的 ' + id + '，previous 为原版，new 为暂存版'
    const expected = contentVersion(live.expected)
    let installed = false,
      verified = false
    fs.mkdirSync(work, { mode: 0o700 })
    try {
      record('copy')
      copyPack(live.source, live.text, staged)
      check(snapshot(staged).digest === expected, '暂存校验失败，原件已保留', 500)
      current(item)
      record('publish')
      if (live.target) {
        fs.renameSync(destination, backup)
        conflict(snapshot(backup).version === live.target.version)
      }
      moveFree(staged, destination)
      installed = true
      check(snapshot(destination).digest === expected, '写入校验失败', 500)
      if (item.to === 'library') {
        const path = assetPath(item.name)
        if (live.target) db.packageUpdated(path, stat(join(backup, 'SKILL.md')))
        else db.resetIfReused(path)
      }
      verified = true
      record('verified')
      if (live.target) removeKnown(backup, live.target.entries)
      fs.unlinkSync(log)
      fs.rmdirSync(work)
      return { status: item.action === 'create' ? 'created' : 'updated' }
    } catch (error) {
      if (verified)
        return { status: item.action === 'create' ? 'created' : 'updated', warning: recovery }
      try {
        if (installed) {
          conflict(snapshot(destination).digest === expected)
          fs.renameSync(destination, staged)
        }
        if (stat(backup)) {
          conflict(live.target && snapshot(backup).version === live.target.version)
          moveFree(backup, destination)
        }
        if (stat(staged)) {
          const actual = snapshot(staged)
          // Do not discard a partial or externally changed copy without inspection.
          conflict(actual.digest === expected)
          removeKnown(staged, actual.entries)
        }
        if (stat(log)) fs.unlinkSync(log)
        fs.rmdirSync(work)
      } catch {
        check(false, message(error) + '。' + recovery, error.status === 409 ? 409 : 500)
      }
      throw error
    }
  }

  function commit(input) {
    return execute(tokens.take(input).items, (item) =>
      locked(project, () => {
        current(item)
        if (item.action === 'skip') return { status: 'skipped' }
        const dir = roots(item.to, true)
        return locked(dir, () => publish(item, current(item), dir))
      }),
    )
  }
  return { scan, preview, diff, commit, cancel: tokens.cancel }
}
