import fs from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { resolve, check, stat, atomic, hash } from './files.mjs'
import { message, conflict } from './operations.mjs'
import { snapshot, moveFree, removeKnown, contentVersion, readChecked } from './trees.mjs'
import { copyPack, assetPath } from './skill-packages.mjs'
import { workDir } from './skill-tools.mjs'
import { isSlug } from './skill-header.mjs'
import { diskOwner, onDisk } from './version-content.mjs'

export function pending(dir, name, own) {
  if (!stat(dir)) return
  for (const id of fs.readdirSync(dir)) {
    if (id === own || !workDir.test(id)) continue
    const path = join(dir, id)
    if (!stat(path)?.isDirectory()) continue
    let record
    try {
      const file = join(path, 'state.json')
      const s = stat(file)
      if (s?.isFile() && s.nlink === 1 && s.size < 4096)
        record = JSON.parse(fs.readFileSync(file, 'utf8'))
    } catch {}
    if (!isSlug(record?.name) || record.name === name)
      conflict(false, '待恢复，请先核对 ' + id + ' 中的 previous 和 new')
  }
}

function copyVersion(source, staged) {
  fs.mkdirSync(staged, { mode: 0o700 })
  for (const entry of source.entries) {
    const path = join(staged, entry.path)
    if (entry.type === 'dir') fs.mkdirSync(path, { mode: 0o700 })
    else {
      fs.writeFileSync(path, source.read(entry), { flag: 'wx', mode: 0o600 })
      fs.chmodSync(path, 0o600 | entry.exec)
    }
  }
}

// Shared publication path. Caller owns both locks and re-checks its own preview channel.
export function publishPackage(project, db, item, live, dir, current, origin, restore) {
  const destination = join(dir, item.name)
  const id = '.playbook-sync-' + randomUUID()
  const work = join(dir, id)
  const staged = join(work, 'new'),
    backup = join(work, 'previous')
  const log = join(work, 'state.json')
  let journal, history
  function record(phase) {
    const next = JSON.stringify({ phase, name: item.name, target: item.to })
    atomic(log, next, journal && hash(journal))
    journal = next
  }
  const recovery = '请核对目标目录中的 ' + id + '，previous 为原版，new 为暂存版'
  const expected = contentVersion(live.expected)
  let installed = false,
    verified = false
  const result = { status: item.action === 'create' ? 'created' : 'updated' }
  fs.mkdirSync(work, { mode: 0o700 })
  try {
    record('copy')
    if (restore) copyVersion(live.source, staged)
    else copyPack(live.source, live.text, staged)
    check(snapshot(staged).digest === expected, '暂存校验失败，原件已保留', 500)
    current(item, id)
    // A personal entry may contain evidence embedded anywhere in its prose.
    if (live.view.history) {
      const file = resolve(project, live.view.history.split('/'), true)
      if (!stat(file)) atomic(file, live.target.text)
      const saved = fs.readFileSync(file, {
        flag: fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW,
      })
      conflict(saved.equals(Buffer.from(live.target.text)), '历史记录校验失败，已保留个人版')
    }
    if (item.to === 'library') {
      const path = assetPath(item.name)
      const before = onDisk(project, path, true)
      conflict(before?.version === live.target?.version)
      const after = { ...snapshot(staged), read: (e) => readChecked(join(staged, e.path), e) }
      conflict(after.digest === expected)
      history = db.history.prepare(path, before, after, origin, restore)
      conflict(history)
      history.stage(diskOwner(stat(staged)))
      current(item, id)
    }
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
      result.path = path
      result.revision = db.revisionFor(path, live.expected.find((e) => e.path === 'SKILL.md').hash)
      history.finish()
    }
    verified = true
    record('verified')
    if (live.target) removeKnown(backup, live.target.entries)
    fs.unlinkSync(log)
    fs.rmdirSync(work)
    return result
  } catch (error) {
    if (verified) return { ...result, warning: recovery }
    try {
      if (installed) {
        conflict(snapshot(destination).digest === expected)
        fs.renameSync(destination, staged)
      }
      if (stat(backup)) {
        conflict(live.target && snapshot(backup).version === live.target.version)
        moveFree(backup, destination)
      }
      history?.rollback()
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
