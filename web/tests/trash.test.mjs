import fs from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { assetTrash } from '../server/trash.mjs'
import { setFields } from '../shared/markdown.mjs'
import {
  fixture,
  apply,
  item,
  incoming,
  outgoing,
  fileList,
  post,
  write,
} from './transfer-fixture.mjs'

const remove = (...paths) => ({ action: 'trash', paths })
const restore = (id) => ({ action: 'restore', id })
const purge = (id) => ({ action: 'purge', id })
const prompt = 'prompts/会议/记录.md'
const skill = 'skills/demo/SKILL.md'
const sop = 'sop/test.md'
const paper = 'inbox/source.md'
const origin = '[收件箱原文](../inbox/source.md)'
const state = (api) => api.trash({}).items

test('八类正式资产同批去重，引用、草稿、原文、共享图片和本机包均保留，重启找回原件和收藏', (t) => {
  const { root, areas, db, full } = fixture(t)
  const api = assetTrash(root, db)
  const images = join(root, 'assets/shared.png')
  write(images, Buffer.from([0, 255, 0]))
  db.save({ path: paper, content: '# 原文' })
  const local = full('codex', 'demo')
  const inBook = full('library', 'demo')
  const entries = [
    prompt,
    skill,
    sop,
    'cases/c.md',
    'tools/w.md',
    'principles/p.md',
    'rules/a.md',
    'contexts/a.md',
  ]
  for (const path of entries) {
    if (path !== skill)
      db.save({
        path,
        content: setFields('# ' + path + '\n\n' + origin + '\n\n![图](../assets/shared.png)', {
          tags: ['标签'],
        }),
      })
    db.favorite({ path, active: true })
  }
  db.save({
    path: 'prompts/other.md',
    content:
      '# 其他\n\n[链接](../sop/test.md)\n[脚本](../skills/demo/scripts/run.sh)\n![图](../assets/shared.png)',
  })
  const ref = db.drafts.save({
    fields: { category: 'sop', name: '待修改', text: '待处理', path: sop },
  })
  const rawOriginal = fileList(inBook)
  const external = fileList(local)
  const protectedFiles = ['inbox', 'assets', '.playbook/drafts', 'prompts/other.md'].map((p) =>
    join(root, p),
  )
  const kept = protectedFiles.map(fileList)
  const initial = db.list()
  const before = fileList(root)
  const preview = api.preview(remove(...entries, prompt))
  assert.equal(preview.items.length, 8)
  assert.deepEqual(preview.items.find((i) => i.id === sop).refs, ['prompts/other.md'])
  assert.deepEqual(preview.items.find((i) => i.id === skill).refs, ['prompts/other.md'])
  assert.deepEqual(preview.items.find((i) => i.id === sop).drafts, ['待修改'])
  assert.ok(
    preview.items.find((i) => i.id === skill).entries.some((x) => x.path === 'scripts/run.sh'),
  )
  api.cancel({ token: preview.token })
  assert.deepEqual(fileList(root), before)
  assert.deepEqual(
    apply(api, remove(...entries)).map((x) => x.status),
    Array(8).fill('trashed'),
  )
  assert.deepEqual(db.list().favorites, [])
  assert.ok(fs.existsSync(join(root, 'prompts/会议')))
  assert.equal(db.list().notes.length, 2)
  assert.equal(db.drafts.read(ref.id).fields.text, '待处理')
  assert.deepEqual(protectedFiles.map(fileList), kept)
  const other = assetTrash(root, db)
  assert.equal(state(other).length, 8)
  fs.rmdirSync(join(root, 'prompts/会议'))
  for (const it of state(other)) {
    assert.equal(it.state, 'ready')
    assert.equal(apply(other, restore(it.id))[0].status, 'restored')
    const old = initial.notes.find((n) => n.path === it.path)
    const now = db.list().notes.find((n) => n.path === it.path)
    assert.equal(old.created, now.created)
    assert.equal(old.content, now.content)
    assert.notEqual(old.revision, now.revision)
    assert.throws(() => db.save(old), { status: 409 })
  }
  assert.deepEqual(state(other), [])
  assert.deepEqual(db.list().favorites.sort(), entries.sort())
  assert.deepEqual(fileList(inBook), rawOriginal)
  assert.deepEqual(fileList(local), external)
  assert.ok(!fs.existsSync(areas.agents))
  assert.deepEqual(protectedFiles.map(fileList), kept)
})

test('整理影响按整批计算，删除最后一个成果后再恢复', (t) => {
  const { root, db } = fixture(t)
  const api = assetTrash(root, db)
  const second = 'cases/test.md'
  db.save({ path: paper, content: '# 留在原地' })
  for (const path of [sop, second]) db.save({ path, content: origin })
  assert.deepEqual(api.preview(remove(sop)).items[0].pending, [])
  assert.deepEqual(api.preview(remove(sop, second)).items[0].pending, [paper])
  apply(api, remove(sop))
  assert.deepEqual(api.preview(remove(second)).items[0].pending, [paper])
  apply(api, remove(second))
  assert.deepEqual(
    db.list().notes.map((n) => n.path),
    [paper],
  )
  apply(api, restore(state(api)[0].id))
  assert.deepEqual(
    db.list().notes.flatMap((n) => n.info.sources),
    [paper],
  )
})

test('删除和原样恢复使旧收录、导出和编辑基准同时失效。重新收录不继承旧收藏', (t) => {
  const { root, sync, db, full } = fixture(t)
  const local = full('codex', 'demo')
  const external = fileList(local)
  const api = assetTrash(root, db)
  const collect = incoming(item('demo'))
  apply(sync, collect)
  const [original] = db.list().notes
  db.favorite({ path: skill, active: true })
  const oldIn = sync.preview(collect),
    oldOut = sync.preview(outgoing('agents', item('demo', 'library')))
  apply(api, remove(skill))
  assert.equal(sync.scan({}).items[0].status, 'new')
  assert.equal(sync.scan({ direction: 'export' }).items.length, 0)
  apply(api, restore(state(api)[0].id))
  for (const { token } of [oldIn, oldOut])
    assert.equal(sync.commit({ token }).results[0].status, 'conflict')
  assert.throws(() => db.save(original), { status: 409 })
  assert.throws(() => db.favorite({ ...original, active: false }), { status: 409 })
  assert.equal(sync.scan({}).items[0].status, 'same')
  apply(api, remove(skill))
  const [old] = state(api)
  apply(sync, collect)
  assert.deepEqual(db.list().favorites, [])
  assert.throws(() => api.preview(restore(old.id)), /原路径已被占用/)
  apply(api, remove(skill))
  assert.equal(state(api).length, 2)
  apply(api, restore(old.id))
  const [second] = state(api)
  assert.notEqual(second.id, old.id)
  const cancel = api.preview(purge(second.id))
  api.cancel({ token: cancel.token })
  assert.throws(() => api.commit({ token: cancel.token }))
  assert.equal(state(api).length, 1)
  assert.equal(apply(api, purge(second.id))[0].status, 'purged')
  assert.deepEqual(state(api), [])
  assert.equal(db.list().notes[0].content, original.content)
  assert.deepEqual(fileList(local), external)
  assert.deepEqual(db.list().favorites, [skill])
})

test('拒绝伪造目标、过期删除、跨站请求及跨动作凭据，失败不波及同批成功项', async (t) => {
  const { root, db, full, listen } = fixture(t)
  const api = assetTrash(root, db)
  const dir = full('library', 'demo')
  db.save({ path: sop, content: '# A' })
  db.favorite({ path: skill, active: true })
  for (const invalid of [
    paper,
    '/etc/hosts',
    'skills/..',
    'templates/prompt.md',
    '.playbook/drafts/one',
    'assets/a.md',
    'skills/demo/scripts/run.sh',
    'skills/demo',
    'sop/../test.md',
  ]) {
    assert.throws(() => api.preview(remove(invalid)))
  }
  assert.throws(() => api.preview(remove()))
  assert.throws(() => api.preview(purge('../sop')))
  const base = await listen()
  assert.equal(
    (await post(base, 'assets/preview', remove(sop), 'https://invalid.example')).status,
    403,
  )
  const { token } = await (await post(base, 'assets/preview', remove(sop, skill))).json()
  assert.equal((await post(base, 'skill-sync/commit', { token })).status, 409)
  assert.equal((await post(base, 'assets/commit', { token, action: 'purge' })).status, 400)
  write(join(dir, 'extra'), 'after')
  const result = await (await post(base, 'assets/commit', { token })).json()
  assert.deepEqual(
    result.results.map((r) => r.status),
    ['trashed', 'conflict'],
  )
  assert.deepEqual(db.list().favorites, [skill])
  assert.equal(state(api).length, 1)
  assert.equal((await post(base, 'assets/commit', { token })).status, 409)
  const retry = api.preview(remove(skill))
  fs.symlinkSync(root, join(dir, 'link'))
  assert.ok(api.commit({ token: retry.token }).results[0].error)
  assert.throws(() => api.preview(remove(skill)))
  assert.equal(state(api).length, 1)
})

test('批量移动遇到权限异常，原件和收藏保持不变，重试不重复移动成功项', (t) => {
  const { db, root } = fixture(t)
  const api = assetTrash(root, db)
  for (const path of [sop, prompt]) {
    db.save({ path, content: '# 原始内容' })
    db.favorite({ path, active: true })
  }
  const link = fs.linkSync
  const fail = t.mock.method(fs, 'linkSync', (a, b) => {
    if (a === join(root, prompt)) throw Object.assign(Error(), { code: 'EACCES' })
    return link(a, b)
  })
  assert.deepEqual(
    apply(api, remove(sop, prompt)).map((r) => r.status),
    ['trashed', 'failed'],
  )
  assert.deepEqual(db.list().favorites, [prompt])
  assert.deepEqual(
    db.list().notes.map((n) => n.path),
    [prompt],
  )
  assert.equal(state(api).length, 1)
  fail.mock.restore()
  apply(api, remove(prompt))
  assert.deepEqual(
    state(api)
      .map((r) => r.path)
      .sort(),
    [prompt, sop].sort(),
  )
})

test('彻底删除中断只允许确认剩余条目，未知文件和改动过的记录受保护', (t) => {
  const { root, db, full } = fixture(t)
  full('library', 'demo')
  const api = assetTrash(root, db)
  apply(api, remove(skill))
  const [before] = state(api)
  const { token } = api.preview(purge(before.id))
  const unlink = fs.unlinkSync
  let count = 0
  const fail = t.mock.method(fs, 'unlinkSync', (path) => {
    if (path.includes('/original/') && ++count === 2) throw Error('stop')
    return unlink(path)
  })
  assert.equal(api.commit({ token }).results[0].status, 'conflict')
  fail.mock.restore()
  const next = assetTrash(root, db)
  const [after] = state(next)
  assert.equal(after.state, 'purging')
  assert.equal(after.count, before.count - 1)
  assert.throws(() => next.preview(restore(before.id)), /清除/)
  const pending = next.preview(purge(after.id))
  const extra = join(root, '.playbook', 'trash', after.id, 'original/unknown')
  write(extra, '外部添加的文件')
  assert.ok(next.commit({ token: pending.token }).results[0].error)
  assert.equal(fs.readFileSync(extra, 'utf8'), '外部添加的文件')
  fs.unlinkSync(extra)
  assert.equal(apply(next, purge(after.id))[0].status, 'purged')
  assert.deepEqual(state(next), [])
})

test('恢复中断后核对已落盘的完整包，只在再次确认后补齐原收藏', (t) => {
  const { root, db, full } = fixture(t)
  const api = assetTrash(root, db)
  const dir = full('library', 'demo')
  const before = fileList(dir)
  db.favorite({ path: skill, active: true })
  apply(api, remove(skill))
  const [row] = state(api)
  const failed = t.mock.method(db, 'membership', () => {
    throw Error('stop')
  })
  assert.ok(apply(api, restore(row.id))[0].error)
  failed.mock.restore()
  const fresh = assetTrash(root, db)
  assert.equal(state(fresh)[0].state, 'restored')
  assert.deepEqual(fileList(dir), before)
  assert.throws(() => fresh.preview(purge(row.id)))
  assert.equal(apply(fresh, restore(row.id))[0].status, 'restored')
  assert.deepEqual(state(fresh), [])
  assert.deepEqual(db.list().favorites, [skill])
})

test('恢复与彻底删除都复查记录，拒绝父目录链接、伪造清单和已恢复的版本', (t) => {
  const { root, db } = fixture(t)
  const api = assetTrash(root, db)
  db.save({ path: prompt, content: '原件' })
  apply(api, remove(prompt))
  const [row] = state(api)
  const old = api.preview(purge(row.id))
  const pending = api.preview(restore(row.id))
  const dir = join(root, 'prompts/会议')
  fs.rmdirSync(dir)
  fs.symlinkSync(join(root, 'templates'), dir)
  assert.ok(api.commit({ token: pending.token }).results[0].error)
  assert.ok(!fs.existsSync(join(root, 'templates/记录.md')))
  fs.unlinkSync(dir)
  apply(api, restore(row.id))
  assert.ok(api.commit({ token: old.token }).results[0].error)
  assert.equal(db.list().notes[0].content, '原件')
  apply(api, remove(prompt))
  const [again] = state(api)
  const clear = api.preview(purge(again.id))
  const file = join(root, '.playbook/trash', again.id, 'entry.json')
  write(file, fs.readFileSync(file, 'utf8').replace(prompt, '../templates/prompt.md'))
  assert.ok(api.commit({ token: clear.token }).results[0].error)
  assert.equal(state(api)[0].state, 'invalid')
  assert.equal(fs.readFileSync(join(file, '../original'), 'utf8'), '原件')
})

test('移入后本机状态写入中断，重新收录同路径也不会继承旧收藏或接受遗留编辑', (t) => {
  const { root, db, full, sync } = fixture(t)
  const api = assetTrash(root, db)
  full('library', 'demo')
  full('codex', 'demo')
  const [original] = db.list().notes
  db.favorite({ path: skill, active: true })
  const failure = t.mock.method(db, 'membership', () => {
    throw Error('状态更新中断')
  })
  assert.ok(apply(api, remove(skill))[0].error)
  failure.mock.restore()
  assert.equal(state(api)[0].state, 'moving')
  assert.equal(apply(sync, incoming(item('demo')))[0].status, 'created')
  assert.deepEqual(db.list().favorites, [])
  assert.throws(() => db.save(original), { status: 409 })
  assert.throws(() => api.preview(restore(state(api)[0].id)), /占用/)
  const current = fileList(join(root, 'skills/demo'))
  const interrupted = state(api)[0]
  assert.equal(interrupted.occupied, true)
  const preview = api.preview(purge(interrupted.id))
  api.cancel({ token: preview.token })
  assert.equal(state(api)[0].state, 'moving')
  assert.equal(apply(api, purge(interrupted.id))[0].status, 'purged')
  assert.deepEqual(state(api), [])
  assert.deepEqual(fileList(join(root, 'skills/demo')), current)
})

test('移动期间的收藏变化让旧确认失效，未选资产的收藏与时间不丢失', (t) => {
  const { root, db } = fixture(t)
  const api = assetTrash(root, db)
  db.save({ path: prompt, content: '提示词' })
  db.save({ path: sop, content: '流程' })
  const { token } = api.preview(remove(prompt))
  db.favorite({ path: prompt, active: true })
  assert.equal(api.commit({ token }).results[0].status, 'conflict')
  const second = api.preview(remove(prompt))
  const other = db.list().notes.find((n) => n.path === sop)
  db.save({ ...other, content: '新的流程' })
  db.favorite({ path: sop, active: true })
  assert.equal(api.commit({ token: second.token }).results[0].status, 'trashed')
  assert.deepEqual(db.list().favorites, [sop])
  assert.equal(db.list().notes[0].created, other.created)
  apply(api, restore(state(api)[0].id))
  assert.deepEqual(db.list().favorites.sort(), [sop, prompt].sort())
  assert.equal(db.list().notes.find((n) => n.path === sop).created, other.created)
})
