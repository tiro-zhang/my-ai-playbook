import { dirname } from 'node:path'
import { hash, check } from './files.mjs'
import { conflict, locked, plans } from './operations.mjs'
import { scoped } from './local-record.mjs'
import { onDisk } from './version-content.mjs'
import { changes } from './skill-packages.mjs'
import { maxTextBytes, tooLarge, previewText } from './skill-documents.mjs'
import { pending, publishPackage } from './publish-package.mjs'
import { usage } from './asset-usage.mjs'

function side(tree, entry) {
  if (entry?.type !== 'file') return null
  if (entry.size > maxTextBytes) return { reason: tooLarge }
  return previewText(entry.path, tree.read(entry))
}

export function historyActions(root, db, tasks, toolImpact) {
  const libraryId = hash(root)
  const action = (keys, run) => scoped(libraryId, keys, run)
  const { history } = db
  const tokens = plans()
  const impact = (path) => usage(tasks, libraryId, toolImpact, path)
  function list({ path }) {
    const { live, stamp, data, mismatch, previous, ambiguous } = history.open(path, true)
    return {
      stamp,
      versions: data.versions,
      current: live?.digest,
      proofs: data.proofs,
      changed: !!live && !!data.versions.length && data.versions.at(-1).digest !== live.digest,
      replaced: mismatch && !data.pending,
      previousAt: previous?.time,
      recovery: ambiguous
        ? '原件身份已变化，请核对上次操作和本机备份。'
        : history.recovery(data, live),
      observedAt: Date.now(),
    }
  }
  function compare({ path, stamp, from, to }, restore = false) {
    const state = history.open(path)
    const { data, stamp: current } = state
    if (restore)
      check(to !== 'previous' && to !== 'current' && !state.ambiguous, '只能恢复当前资产的留版')
    conflict(current === stamp, '内容已变化，请重新读取版本。')
    check(from !== to, '请选择两个版本')
    const before = history.readSide(state, from)
    const after = history.readSide(state, to)
    return { before, after, changes: changes(before.entries, after.entries), data }
  }
  function preview({ path, stamp, to }) {
    const {
      before,
      after,
      changes: diff,
      data,
    } = compare({ path, stamp, from: 'current', to }, true)
    conflict(!data.pending, '请先核对上次未完成的写入。')
    if (!diff.length) return { changes: diff }
    if (before.skill) pending(dirname(before.file), path.split('/')[1])
    for (const item of after.entries) if (item.type === 'file') after.read(item)
    const affected = impact(path)
    return {
      changes: diff,
      impact: affected,
      token: tokens.issue({ path, stamp, to, revision: affected.revision, digest: after.digest }),
    }
  }
  function commit({ token }) {
    const plan = tokens.take({ token })
    const { path, stamp, to } = plan
    return locked(root, () => {
      const { before, after, data } = compare({ path, stamp, from: 'current', to }, true)
      const validate = () => {
        conflict(
          !data.pending &&
            after.digest === plan.digest &&
            before.version === onDisk(root, path).version,
        )
        conflict(plan.revision === impact(path).revision, '影响范围已变化，请重新预览。')
      }
      validate()
      const options = { from: to, stamp }
      if (!before.skill) {
        db.restoreFile(path, before, after, options)
        return { path }
      }
      const dir = dirname(before.file)
      const item = { name: path.split('/')[1], action: 'replace', to: 'library' }
      const current = (_, own) => {
        pending(dir, item.name, own)
        validate()
      }
      const live = { source: after, target: before, expected: after.entries, view: {} }
      return locked(dir, () => {
        current()
        return publishPackage(root, db, item, live, dir, current, '恢复版本', options)
      })
    })
  }
  const pair = ['path', 'stamp', 'from', 'to']
  return {
    list: action(['path'], list),
    name: action(['path', 'stamp', 'version', 'name'], (input) =>
      locked(root, () => {
        history.rename(input.path, input.stamp, input.version, input.name)
        return list(input)
      }),
    ),
    compare: action(pair, (input) => ({ changes: compare(input).changes })),
    diff: action([...pair, 'file'], (input) => {
      const comparison = compare(input)
      const item = comparison.changes.find((c) => c.path === input.file)
      check(item, '请选择本次比较中的文件')
      return {
        before: side(comparison.before, item.before),
        after: side(comparison.after, item.after),
      }
    }),
    preview: action(['path', 'stamp', 'to'], preview),
    commit: action(['token'], commit),
    cancel: action(['token'], ({ token }) => tokens.cancel({ token })),
    recover: action(['path', 'stamp'], (input) =>
      locked(root, () => {
        const result = history.recover(input.path, input.stamp)
        return result.unpublished ? result : list(input)
      }),
    ),
  }
}
