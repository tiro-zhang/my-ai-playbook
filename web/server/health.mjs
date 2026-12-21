import { setImmediate as yieldTurn } from 'node:timers/promises'
import { check, hash } from './files.mjs'
import { scoped } from './local-record.mjs'
import { references } from './asset-usage.mjs'
import { inspectAssets } from './diagnose-assets.mjs'
import { evidenceDigest } from './version-content.mjs'
import { assetPath } from './skill-packages.mjs'
import { syncLabels } from '../shared/sync-state.mjs'
import { message } from './operations.mjs'

function referenceIssue(ref, notes) {
  const note = notes.get(ref.path)
  if (!note) return '已移走或不可用'
  if (note.generation !== ref.generation || note.copyRevision !== ref.version) return '版本已变化'
}
function checkReferences(tasks, libraryId, notes, report) {
  const group = report.group
  const { items, error, revision } = references(tasks, libraryId, group)
  if (error) return report.fail(error)
  report.revision = revision
  if (group === 'relationships') {
    for (const pair of items) {
      report.checked++
      const failures = pair
        .map((ref) => ({ ref, reason: referenceIssue(ref, notes) }))
        .filter((x) => x.reason)
      if (!failures.length) continue
      const path = failures[0].ref.path
      const other = pair.find((r) => r.path !== path).path
      report.problem(
        failures.some((x) => !notes.has(x.ref.path)) ? 'blocked' : 'review',
        path,
        '手动关联 · ' + failures[0].reason + (failures.length > 1 ? '（两端均需核对）' : ''),
        { other },
        pair.map((ref) => notes.get(ref.path)?.copyRevision),
      )
    }
    return
  }
  const ids = items.flatMap((c) => c.companions.filter((m) => m.plugin).map((m) => m.plugin))
  const pins = new Map(tasks['combinations/resolve']({ libraryId, ids }).map((p) => [p.id, p]))
  for (const combination of items) {
    const { scene, name, id } = combination
    for (const role of ['materials', 'companions']) {
      for (const [index, ref] of combination[role].entries()) {
        report.checked++
        const pin = pins.get(ref.plugin)
        const reason = ref.plugin
          ? pin?.version === ref.version && pin?.name === ref.name
            ? ''
            : '指定插件快照缺失或不可用'
          : referenceIssue(ref, notes)
        if (!reason) continue
        const position = (role === 'materials' ? '复制材料' : '配套资料') + ' ' + (index + 1)
        report.problem(
          ref.plugin || !notes.has(ref.path) ? 'blocked' : 'review',
          ref.path,
          position + ' · ' + reason,
          {
            scene,
            name,
            combo: id,
            plugin: ref.plugin
              ? ref.name + ' · ' + ref.version + ' · ' + ref.plugin.slice(0, 10)
              : undefined,
          },
          ref.plugin ? ref.plugin : notes.get(ref.path)?.copyRevision,
        )
      }
    }
  }
}
async function checkProofs(db, notes, report) {
  const counts = report.counts
  counts.never = counts.verified = counts.review = counts.unknown = 0
  for (const note of notes.values()) {
    const path = note.path
    if (report.checked % 12 === 0) await yieldTurn()
    try {
      const unverified = note.info.state === '待验证'
      if (unverified && !db.history.hadProof(path)) {
        counts.never++
        report.checked++
        continue
      }
      const { live, data, stamp } = db.history.open(path)
      const proof = data.proofs.at(-1)
      const basis = { basis: proof?.id, verifiedAt: proof?.time, stamp }
      if (unverified && !proof) counts.never++
      else if (note.info.state === '需复查') {
        counts.review++
        report.problem('review', path, '已明确标记需复查', basis)
      } else if (!proof) {
        counts.unknown++
        report.problem('review', path, '已验证声明缺少对应版本依据，请核对实际结果。', basis)
      } else if (data.review || data.pending || proof.content !== evidenceDigest(live)) {
        counts.review++
        report.problem('review', path, '内容与原验证依据不再对应，需复查。', basis)
      } else if (unverified) counts.never++
      else counts.verified++
      report.checked++
    } catch (e) {
      report.fail(path + ' · ' + message(e))
    }
  }
}

function checkSync(status, libraryId, report) {
  const { items, scopes } = status({ libraryId })
  report.counts.unchecked = 0
  report.observations = []
  const unchecked = new Set()
  const mostRecent = new Map()
  for (const row of items) {
    const { name, tool, toolIds, state, at, last } = row
    if (state === 'unchecked') {
      report.counts.unchecked++
      for (const id of toolIds) unchecked.add(id)
      continue
    }
    report.checked++
    if (at) mostRecent.set(tool, Math.max(at, mostRecent.get(tool) ?? 0))
    if (state === 'same' || state === 'empty') continue
    const impact = ['blocked', 'pending', 'conflict', 'error'].includes(state)
      ? 'blocked'
      : 'review'
    const former = state === 'stale' && last ? ' · 上次' + syncLabels[last.state] : ''
    report.problem(impact, assetPath(name), syncLabels[state] + former, {
      tool,
      toolIds,
      at,
      last,
      state,
      detail: row.reason,
    })
  }
  for (const s of scopes) {
    if (s.at) mostRecent.set(s.tool, Math.max(s.at, mostRecent.get(s.tool) ?? 0))
    if (s.state !== 'empty' && !items.some((r) => r.tool === s.tool && r.state === s.state))
      report.problem('blocked', undefined, syncLabels[s.state], {
        tool: s.tool,
        toolIds: [s.tool],
        at: s.at,
        detail: s.reason,
      })
  }
  report.unchecked = [...unchecked]
  report.observations = [...mostRecent].map(([tool, at]) => ({ tool, at }))
}

// Each group is independently retryable. No report is written to the library.
export function healthActions(root, db, tasks, status) {
  const libraryId = hash(root)
  return {
    check: scoped(libraryId, ['group'], async ({ group }) => {
      check(
        ['files', 'relationships', 'combinations', 'sync', 'verification'].includes(group),
        '请选择检查范围',
      )
      const failures = new Set()
      const issues = new Map()
      const report = {
        group,
        checked: 0,
        counts: {},
        fail: (reason) => failures.add(reason),
        problem: (impact, path, reason, details = {}, evidence) => {
          const item = { group, impact, path, reason, ...details }
          const key = hash(JSON.stringify([item, evidence]))
          issues.set(key, { key, ...item })
        },
      }
      try {
        if (group === 'files') await inspectAssets(root, db, report)
        else if (group === 'sync') checkSync(status, libraryId, report)
        else {
          const library = db.list((path) => report.fail(path + ' 无法读取，请核对权限后重试。'))
          const notes = new Map(
            library.notes.filter((n) => !n.path.startsWith('inbox/')).map((n) => [n.path, n]),
          )
          if (group === 'verification') await checkProofs(db, notes, report)
          else checkReferences(tasks, libraryId, notes, report)
        }
      } catch (e) {
        report.fail(message(e))
      }
      return {
        group,
        checked: report.checked,
        counts: report.counts,
        observations: report.observations,
        unchecked: report.unchecked,
        revision: report.revision,
        at: Date.now(),
        failures: [...failures],
        issues: [...issues.values()],
      }
    }),
  }
}
