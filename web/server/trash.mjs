import fs from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { atomic, check, hash, resolve, stat } from './files.mjs'
import { notePath } from './library.mjs'
import { conflict, exact, execute, locked, message, plans } from './operations.mjs'
import {
  directory,
  moveFree,
  readChecked,
  removeKnown,
  snapshot,
  summary,
  uniqueName,
} from './trees.mjs'
import { linkedPaths } from '../shared/markdown.mjs'
import {
  documentVersion,
  isDocument,
  maxTextBytes,
  previewText,
  tooLarge,
} from './skill-documents.mjs'

const base = ['.playbook', 'trash']
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
function validateId(id) {
  check(typeof id === 'string' && uuid.test(id), '回收站标识无效')
}
function formal(path) {
  const parts = notePath(path)
  check(parts[0] !== 'inbox', '仅可删除正式资产')
  return parts
}

export function assetTrash(project, db) {
  const tokens = plans()
  function location(path, create = false) {
    const parts = formal(path)
    const skill = parts[0] === 'skills'
    if (skill) parts.pop()
    const name = parts.pop()
    const dir = directory(project, parts, create)
    uniqueName(dir, name)
    return { file: join(dir, name), single: skill ? undefined : name }
  }
  function recordDir(id, create = false) {
    validateId(id)
    const dir = directory(project, base, create)
    if (create) fs.mkdirSync(join(dir, id), { mode: 0o700 })
    return directory(dir, [id])
  }
  function writeRecord(record, phase, revision) {
    const data = { ...record, phase }
    const text = JSON.stringify({ data, checksum: hash(JSON.stringify(data)) })
    atomic(resolve(project, [...base, data.id, 'entry.json']), text, revision)
    return hash(text)
  }
  function readRecord(id) {
    const dir = recordDir(id)
    const file = resolve(project, [...base, id, 'entry.json'])
    conflict(stat(file), '记录已移走，请刷新')
    const text = fs.readFileSync(file, 'utf8')
    let record
    try {
      const { data, checksum } = JSON.parse(text)
      check(data.id === id && hash(JSON.stringify(data)) === checksum, '回收站记录已改变')
      record = data
    } catch {
      check(false, '回收站清单损坏，请核对本机记录')
    }
    const { path, phase, entries, version } = record
    formal(path)
    check(
      ['moving', 'ready', 'restoring', 'purging'].includes(phase) && Array.isArray(entries),
      '回收站记录异常',
    )
    const payload = join(dir, 'original')
    const { file: dest, single } = location(path)
    const actual = stat(payload) ? snapshot(payload, single) : null
    let state = phase
    if (phase === 'purging') {
      const known = new Map(entries.map((e) => [e.path, JSON.stringify(e)]))
      conflict(
        !actual || actual.entries.every((e) => known.get(e.path) === JSON.stringify(e)),
        '剩余内容与清单不符，请人工核对',
      )
    } else if (phase === 'restoring' && !actual) {
      conflict(
        stat(dest) && snapshot(dest, single).version === version,
        '恢复中断，请核对原位置与记录',
      )
      state = 'restored'
    } else {
      conflict(actual?.version === version, '回收站原件已变化，请核对完整性')
    }
    const revision = hash(text)
    const remaining = actual?.entries ?? []
    const occupied = !!stat(dest)
    // An interrupted but verified copy may be stranded behind a new asset at its old path.
    const canPurge =
      ['ready', 'purging'].includes(state) || (occupied && ['moving', 'restoring'].includes(state))
    const view = {
      id,
      path,
      name: record.name,
      deleted: record.deleted,
      created: record.created,
      favorite: record.favorite,
      state,
      entries: remaining,
      ...summary(remaining),
      occupied,
      canPurge,
      total: summary(entries).count,
    }
    const stamp = hash(
      JSON.stringify([revision, actual?.version, state, db.generation(path), view.occupied]),
    )
    return { record, revision, payload, dir, dest, single, actual, view, stamp }
  }
  function trash(input) {
    exact(input, [])
    const dir = directory(project, base)
    if (!stat(dir)) return { items: [] }
    const items = fs
      .readdirSync(dir)
      .filter((id) => uuid.test(id))
      .map((id) => {
        try {
          return readRecord(id).view
        } catch (error) {
          return {
            id,
            name: '待核对记录',
            state: 'invalid',
            error: message(error),
            entries: [],
            count: 0,
            size: 0,
          }
        }
      })
    return { items: items.sort((a, b) => (b.deleted ?? 0) - (a.deleted ?? 0)) }
  }
  function removeRecord(dir, revision) {
    const file = resolve(dir, ['entry.json'])
    conflict(fs.readdirSync(dir).length === 1 && hash(fs.readFileSync(file)) === revision)
    fs.unlinkSync(file)
    fs.rmdirSync(dir)
  }
  function selected(note, favorites) {
    const { file, single } = location(note.path)
    const tree = snapshot(file, single)
    const favorite = favorites.includes(note.path)
    const stamp = hash(JSON.stringify([tree.version, note.revision, note.created, favorite]))
    return { stamp, file, single, tree, favorite }
  }

  function planRemoval(paths) {
    check(Array.isArray(paths) && paths.length > 0, '请先选择正式资产')
    const chosen = new Set(paths)
    for (const path of chosen) formal(path)
    const { notes, favorites } = db.list()
    const byPath = new Map(notes.map((n) => [n.path, n]))
    const kept = notes.filter((n) => !chosen.has(n.path))
    const links = kept.map((n) => [n.path, linkedPaths(n.path, n.content)])
    const drafts = db.drafts.list().map((d) => db.drafts.read(d.id))
    const sources = new Set(kept.flatMap((n) => n.info.sources))
    return [...chosen].map((path) => {
      const note = byPath.get(path)
      check(note, '请选择仍在库内的正式资产')
      const { stamp, tree, favorite } = selected(note, favorites)
      const folder = path.startsWith('skills/') && path.slice(0, -'SKILL.md'.length)
      const refs = links
        .filter(([, targets]) =>
          targets.some((x) => x === path || (folder && x.startsWith(folder))),
        )
        .map(([p]) => p)
      return {
        id: path,
        name: note.info.title,
        path,
        stamp,
        entries: tree.entries,
        ...summary(tree.entries),
        favorite,
        refs,
        drafts: drafts
          .filter((d) => d.fields.path === path)
          .map((d) => d.fields.name || '未命名草稿'),
        pending: note.info.sources.filter((p) => byPath.has(p) && !sources.has(p)),
      }
    })
  }

  function preview(input) {
    const { action } = input
    let items
    if (action === 'trash') {
      exact(input, ['action', 'paths'])
      items = planRemoval(input.paths)
    } else {
      exact(input, ['action', 'id'])
      check(action === 'restore' || action === 'purge', '不支持该回收站操作')
      const { view, stamp } = readRecord(input.id)
      if (action === 'restore') {
        conflict(view.state !== 'purging', '已开始清除，无法恢复不完整记录')
        conflict(
          !view.occupied || view.state === 'restored',
          '原路径已被占用，请保留两份并核对现有内容',
        )
      } else conflict(view.canPurge, '先核对中断的移动或恢复')
      items = [{ ...view, stamp }]
    }
    const token = tokens.issue({
      action,
      items: items.map(({ id, name, stamp }) => ({ id, name, stamp })),
    })
    return { token, action, items: items.map(({ stamp, ...view }) => view) }
  }

  function move(item) {
    const { notes, favorites } = db.list()
    const note = notes.find((n) => n.path === item.id)
    conflict(note, '资产已移走，请刷新')
    const { file, single, tree, favorite, stamp } = selected(note, favorites)
    conflict(stamp === item.stamp)
    const record = {
      id: randomUUID(),
      path: note.path,
      name: note.info.title,
      deleted: Date.now(),
      created: note.created,
      favorite,
      entries: tree.entries,
      version: tree.version,
    }
    const dir = recordDir(record.id, true)
    const payload = join(dir, 'original')
    let revision
    try {
      revision = writeRecord(record, 'moving')
      conflict(snapshot(file, single).version === tree.version)
      moveFree(file, payload, !!single)
      conflict(snapshot(payload, single).version === tree.version)
      db.membership(note.path)
      writeRecord(record, 'ready', revision)
      return { status: 'trashed' }
    } catch (error) {
      if (stat(payload)) check(false, '移入中断，请到回收站核对原件和收藏', 409)
      if (revision) removeRecord(dir, revision)
      else if (!fs.readdirSync(dir).length) fs.rmdirSync(dir)
      throw error
    }
  }

  function restore(live) {
    const { dir, record, revision, payload, single, view } = live
    const { file } = location(record.path, true)
    let current = revision
    if (view.state !== 'restored') {
      conflict(!stat(file), '原路径已被占用')
      current = writeRecord(record, 'restoring', revision)
      moveFree(payload, file, !!single)
    }
    conflict(snapshot(file, single).version === record.version, '恢复中断，请核对原位置')
    db.membership(record.path, record, true)
    db.history.resume(record.path)
    removeRecord(dir, current)
    return { status: 'restored' }
  }
  function purge(live) {
    const { dir, record, revision, payload, single, actual } = live
    conflict(live.view.canPurge)
    const current = writeRecord(record, 'purging', revision)
    try {
      if (actual) removeKnown(payload, actual.entries, !!single)
      removeRecord(dir, current)
      return { status: 'purged' }
    } catch {
      check(false, '清除中断，请到回收站核对剩余内容后再确认', 409)
    }
  }
  function commit(input) {
    const { items, action } = tokens.take(input)
    return execute(items, (item) =>
      locked(project, () => {
        if (action === 'trash') return move(item)
        const live = readRecord(item.id)
        conflict(live.stamp === item.stamp)
        return action === 'restore' ? restore(live) : purge(live)
      }),
    )
  }
  function manifest(path, revision) {
    check(formal(path)[0] === 'skills', '请选择库内 Skill')
    const { file } = location(path)
    const { entries, version } = snapshot(file)
    const main = entries.find((e) => e.type === 'file' && e.path === 'SKILL.md')
    check(main, '找不到入口文件')
    if (revision !== undefined)
      conflict(db.revisionFor(path, main.hash) === revision, '入口已变化，请刷新后重新核对')
    return { entries, packageVersion: version }
  }
  function files(input) {
    exact(input, ['path', 'revision'])
    const tree = manifest(input.path, input.revision)
    return { ...tree, ...summary(tree.entries) }
  }
  function skillFile(input) {
    exact(input, ['path', 'revision', 'packageVersion', 'file', 'documentVersion'])
    const { path, revision, packageVersion, file } = input
    check(typeof revision === 'string' && typeof packageVersion === 'string', '请先核对入口和目录')
    const tree = manifest(path, revision)
    conflict(tree.packageVersion === packageVersion, 'Skill 目录已变化，请刷新后重新核对')
    const entry = tree.entries.find((e) => e.type === 'file' && e.path === file)
    function verifyHit() {
      if (input.documentVersion === undefined) return
      const { file: dir } = location(path)
      conflict(
        entry &&
          isDocument(file) &&
          !entry.exec &&
          documentVersion(dir, input, file, entry.hash) === input.documentVersion,
        '文件已变化，请重新检索',
      )
    }
    verifyHit()
    check(entry, '文件不在当前包的清单中')
    const info = { file, size: entry.size }
    if (entry.size > maxTextBytes) return { ...info, reason: tooLarge }
    // Only the matched, verified manifest path can reach the filesystem.
    const parts = [...notePath(path).slice(0, -1), ...entry.path.split('/')]
    const bytes = readChecked(resolve(project, parts, false, 409), entry)
    verifyHit()
    return { ...info, ...previewText(file, bytes) }
  }
  return { trash, preview, commit, cancel: tokens.cancel, files, 'skill-file': skillFile }
}
