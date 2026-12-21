import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import { join } from 'node:path'
import { library } from '../server/library.mjs'
import { hash } from '../server/files.mjs'
import { assetTrash } from '../server/trash.mjs'
import { classification } from '../server/classification.mjs'
import { kinds } from '../shared/materials.mjs'
import {
  fixture,
  write,
  fileList,
  post,
  apply,
  incoming,
  item,
  header,
} from './transfer-fixture.mjs'

const rule = 'rules/制作.md'
const skill = 'skills/budget/SKILL.md'
async function book(t) {
  const f = fixture(t)
  const base = await f.listen()
  const { libraryId } = f.db.list()
  const note = (path) => f.db.list().notes.find((n) => n.path === path)
  const ref = (path) => ({
    path,
    generation: note(path).generation,
    version: note(path).copyRevision,
  })
  const save = (path, content) => f.db.save({ path, content, revision: note(path)?.revision })
  async function call(action, data = {}, expected = 200) {
    const r = await post(base, 'history/' + action, { libraryId, ...data })
    const body = await r.json()
    assert.equal(r.status, expected, action + ' ' + JSON.stringify(body))
    return body
  }
  const list = (path) => call('list', { path })
  async function name(path, label, version = 'current') {
    return call('name', { path, stamp: (await list(path)).stamp, name: label, version })
  }
  async function preview(path, to) {
    return call('preview', { path, stamp: (await list(path)).stamp, to })
  }
  const restore = async (path, to) => call('commit', { token: (await preview(path, to)).token })
  const read = (path) => fs.readFileSync(join(f.root, path), 'utf8')
  return { ...f, base, libraryId, note, ref, save, call, list, name, preview, restore, read }
}

test('V1/V2 旧库按需留版，八类正式条目保存前后可找回，收件箱和重复保存不新增', async (t) => {
  const f = await book(t)
  for (const k of kinds) {
    const path = k === 'skills' ? skill : k + '/测试.md'
    const text = k === 'skills' ? header('budget') : '# 旧版\r\n  保留\r\n'
    write(join(f.root, path), text)
    const old = fileList(f.root)
    assert.deepEqual((await f.list(path)).versions, [])
    assert.deepEqual(fileList(f.root), old)
    f.save(path, text + '新')
    const h = await f.list(path)
    assert.deepEqual(
      h.versions.map((v) => v.source),
      ['修改前原件', '正式保存'],
    )
    const previous = f.note(path).copyRevision
    f.save(path, text + '新')
    assert.equal(f.note(path).copyRevision, previous)
    assert.deepEqual(library(f.root).history.open(path).data.versions, h.versions)
    const initial = f.db.history.version(f.db.history.open(path).data, null, h.versions[0].id)
    assert.equal(initial.read(initial.entries[0]).toString(), text)
  }
  f.save('inbox/待整理.md', '草稿')
  assert.equal(f.db.history.knownPaths().length, 8)
  assert.equal(f.db.list().notes.length, 9)
  await f.call('list', { path: 'inbox/待整理.md' }, 400)
  await f.call('list', { path: '.playbook/asset-history/x.md' }, 400)
  await f.call('list', { path: skill, libraryId: 'foreign' }, 409)
})

test('V3/V4 两份非当前版、原始换行、命名和外部编辑，刷新不写入', async (t) => {
  const f = await book(t)
  f.save(rule, '# 甲\r\n  第一版\r\n')
  let h = await f.name(rule, '稳定版')
  assert.equal(h.versions.length, 1)
  assert.deepEqual((await f.name(rule, '稳定版')).versions, h.versions)
  await f.call('name', { path: rule, stamp: h.stamp, name: '  ', version: 'current' }, 400)
  write(join(f.root, rule), '中间版本')
  write(join(f.root, rule), '# 乙\n')
  const before = fileList(f.root)
  assert.equal((await f.list(rule)).changed, true)
  await f.call('name', { path: rule, stamp: h.stamp, name: '过期', version: 'current' }, 409)
  assert.deepEqual(fileList(f.root), before)
  f.save(rule, '# 丙')
  h = await f.name(rule, '外部版', (await f.list(rule)).versions[1].id)
  assert.deepEqual(
    h.versions.map((v) => v.source),
    ['首次保存', '外部改动', '正式保存'],
  )
  const [a, b] = h.versions
  const input = { path: rule, from: a.id, to: b.id, stamp: h.stamp }
  const { changes } = await f.call('compare', input)
  assert.equal(changes.length, 1)
  const pair = await f.call('diff', { ...input, file: changes[0].path })
  assert.equal(pair.before.text, '# 甲\r\n  第一版\r\n')
  assert.equal(pair.after.text, '# 乙\n')
  assert.equal(
    (await f.call('diff', { ...input, file: changes[0].path, from: b.id, to: a.id })).after.text,
    pair.before.text,
  )
  await f.call('diff', { ...input, file: '../secret' }, 400)
  f.save('sop/其他.md', '# 其他')
  await f.call('compare', { ...input, to: (await f.list('sop/其他.md')).versions[0].id }, 400)
})

test('V2/V4/V5 只改资源的整包收录，双向恢复保留每个文件、类型、执行位、空目录与隐藏项', async (t) => {
  const f = await book(t)
  const dir = f.full('library', 'budget')
  const tool = f.full('codex', 'budget')
  fs.chmodSync(join(tool, 'scripts/run.sh'), 0o644)
  fs.rmSync(join(tool, 'empty'), { recursive: true })
  write(join(tool, 'empty'), '变成文件')
  fs.unlinkSync(join(tool, '.hidden'))
  write(join(tool, 'assets/pixel.bin'), Buffer.from([0, 2]))
  fs.mkdirSync(join(tool, 'blank'))
  const original = fileList(dir),
    updated = fileList(tool)
  const result = apply(f.sync, incoming(item('budget', 'codex', true)))
  assert.equal(result[0].status, 'updated', JSON.stringify(result))
  const h = await f.list(skill)
  assert.deepEqual(
    h.versions.map((v) => v.source),
    ['修改前原件', '工具收录'],
  )
  const [a, b] = h.versions
  const query = { path: skill, stamp: h.stamp, from: a.id, to: b.id }
  const { changes } = await f.call('compare', query)
  assert.deepEqual(
    new Set(changes.map((x) => x.path)),
    new Set(['.hidden', 'blank', 'empty', 'assets/pixel.bin', 'scripts/run.sh']),
  )
  assert.equal(changes.find((x) => x.path === 'scripts/run.sh').action, 'mode')
  const diff = await f.call('diff', { ...query, file: 'assets/pixel.bin' })
  assert.match(diff.before.reason, /二进制/)
  assert.equal(diff.after.text, undefined)
  await f.restore(skill, a.id)
  assert.deepEqual(fileList(dir), original)
  assert.deepEqual(fileList(tool), updated)
  await f.restore(skill, b.id)
  assert.deepEqual(fileList(dir), updated)
  const final = await f.list(skill)
  assert.deepEqual(
    final.versions.slice(-2).map((x) => x.from),
    [a.id, b.id],
  )
  assert.equal((await f.preview(skill, b.id)).token, undefined)
  assert.equal((await f.list(skill)).versions.length, 4)
  assert.ok(!fs.existsSync(join(f.base, 'executed')))
})

test('V5/V6 预览直接关联及两个组合，取消和过期确认无写入，恢复保留创建时间和加星', async (t) => {
  const f = await book(t)
  f.save(rule, '# 初稿')
  f.pack('library', 'budget')
  const created = f.note(rule).created
  f.db.favorite({ path: rule, active: true })
  f.save(rule, '# 当前')
  const first = (await f.list(rule)).versions[0].id
  const send = async (route, input) => {
    const response = await post(f.base, route, { ...input, libraryId: f.libraryId })
    const result = await response.json()
    assert.ok(response.ok, JSON.stringify(result))
    return result
  }
  const pair = [f.ref(rule), f.ref(skill)]
  const link = await send('relationships/add', { revision: null, pair })
  let revision = null
  for (const name of ['制作前预算', '混合式制作']) {
    const item = { scene: '创作', name, materials: [pair[0]], companions: [pair[1]] }
    revision = (await send('combinations/save', { revision, item })).revision
  }
  const files = fileList(f.root)
  const peek = await f.preview(rule, first)
  assert.deepEqual(peek.impact.relationships, [skill])
  assert.deepEqual(peek.impact.combinations.map((i) => i.name).sort(), ['制作前预算', '混合式制作'])
  await f.call('cancel', { token: peek.token })
  await f.call('commit', { token: peek.token }, 409)
  assert.deepEqual(fileList(f.root), files)
  const { token } = await f.preview(rule, first)
  await send('relationships/remove', { revision: link.revision, pair })
  await f.call('commit', { token }, 409)
  assert.equal(f.read(rule), '# 当前')
  const again = await f.preview(rule, first)
  await f.call('commit', { token: again.token })
  await f.call('commit', { token: again.token }, 409)
  assert.equal(f.read(rule), '# 初稿')
  assert.equal(f.note(rule).created, created)
  assert.ok(f.db.list().favorites.includes(rule))
})

test('V6 原件回收再恢复使预览失效，路径重建或外部替换不能继承版本', async (t) => {
  const f = await book(t)
  f.save(rule, '旧件')
  f.save(rule, '新内容')
  const v = (await f.list(rule)).versions[0].id
  const { token } = await f.preview(rule, v)
  const trash = assetTrash(f.root, f.db)
  const drop = () => apply(trash, { action: 'trash', paths: [rule] })
  drop()
  await f.call('list', { path: rule }, 409)
  const id = trash.trash({}).items[0].id
  assert.equal(apply(trash, { action: 'restore', id })[0].status, 'restored')
  assert.equal((await f.list(rule)).versions[0].id, v)
  await f.call('commit', { token }, 409)
  drop()
  f.save(rule, '其他资产')
  const h = await f.list(rule)
  assert.equal(h.versions.length, 1)
  await f.call('preview', { path: rule, stamp: h.stamp, to: v }, 400)
  write(join(f.root, 'replaced'), '其他资产')
  fs.renameSync(join(f.root, 'replaced'), join(f.root, rule))
  assert.equal((await f.list(rule)).replaced, true)
  const replaced = await f.list(rule)
  assert.equal(replaced.versions.length, 0)
  assert.ok(replaced.previousAt)
  const payload = { path: rule, stamp: replaced.stamp }
  await f.call('preview', { ...payload, to: 'previous' }, 400)
  assert.deepEqual(
    (await f.call('compare', { ...payload, from: 'current', to: 'previous' })).changes,
    [],
  )
  write(join(f.root, rule), '外部改动')
  const again = await f.list(rule)
  const diff = await f.call('diff', {
    path: rule,
    stamp: again.stamp,
    from: 'previous',
    to: 'current',
    file: '制作.md',
  })
  assert.equal(diff.before.text, '其他资产')
  assert.equal(diff.after.text, '外部改动')
  await f.name(rule, '新内容')
  await f.call(
    'compare',
    { path: rule, stamp: (await f.list(rule)).stamp, from: 'previous', to: 'current' },
    400,
  )
})

test('V6 预览后资源变化、硬链接、越界及历史损坏均保留当前版本', async (t) => {
  const f = await book(t)
  const dir = f.full('library', 'budget')
  const resource = join(dir, 'scripts/run.sh')
  const original = fs.readFileSync(resource)
  const v = (await f.name(skill, '旧版')).versions[0]
  write(resource, '新')
  let plan = await f.preview(skill, v.id)
  write(resource, '更新')
  await f.call('commit', { token: plan.token }, 409)
  plan = await f.preview(skill, v.id)
  const blob = join(f.root, '.playbook/asset-history/files', hash(original))
  write(blob, '破损')
  await f.call('commit', { token: plan.token }, 409)
  assert.equal(fs.readFileSync(resource, 'utf8'), '更新')
  const link = join(dir, '别名')
  fs.linkSync(resource, link)
  await f.call('list', { path: skill }, 400)
  fs.unlinkSync(link)
  fs.symlinkSync(f.home, link)
  await f.call('list', { path: skill }, 400)
  await f.call('list', { path: 'rules/../../材料.md' }, 400)
  assert.equal(fs.readFileSync(resource, 'utf8'), '更新')
})

test('V2/V6 分类批内磁盘空间不足时仅阻断该项，原文可找回', async (t) => {
  const f = await book(t)
  const paths = [rule, 'tools/工具.md', 'cases/不变.md', 'contexts/变化.md']
  for (const path of paths) write(join(f.root, path), '# ' + path)
  const c = classification(f.root, f.db)
  const preview = () =>
    c.preview({
      items: paths.map((path) => ({ path, revision: f.note(path).revision })),
      add: { tags: ['新'] },
    })
  const only = c.preview({
    items: [{ path: paths[2], revision: f.note(paths[2]).revision }],
    add: { tags: ['新'] },
  })
  c.commit({ token: only.token })
  const { token } = preview()
  write(join(f.root, paths[3]), '外部已改')
  const link = fs.linkSync
  const failure = t.mock.method(fs, 'linkSync', (from, to) => {
    if (to.endsWith('/files/' + hash('# ' + paths[1])))
      throw Object.assign(Error(), { code: 'ENOSPC' })
    link(from, to)
  })
  const result = c.commit({ token })
  failure.mock.restore()
  assert.deepEqual(
    result.results.map((x) => x.status),
    ['updated', 'failed', 'unchanged', 'conflict'],
  )
  assert.equal(f.read(paths[1]), '# ' + paths[1])
  assert.equal(f.read(paths[3]), '外部已改')
  assert.deepEqual(
    (await f.list(rule)).versions.map((v) => v.source),
    ['修改前原件', '批量分类'],
  )
  for (const [i, count] of [2, 0, 2, 0].entries())
    assert.equal((await f.list(paths[i])).versions.length, count)
})

test('V6 发布后历史落盘失败，重启只能核对当前完整结果，保存不重复', async (t) => {
  const f = await book(t)
  f.save(rule, '# 原文')
  const rename = fs.renameSync
  let published = false
  const interrupt = t.mock.method(fs, 'renameSync', (from, to) => {
    if (published && to.endsWith('/records/' + hash(rule) + '.json')) throw Error('interrupted')
    rename(from, to)
    if (to === join(f.root, rule)) published = true
  })
  assert.throws(() => f.save(rule, '# 已写入'), /核对磁盘/)
  interrupt.mock.restore()
  assert.equal(f.read(rule), '# 已写入')
  const restart = library(f.root)
  assert.throws(
    () => restart.save({ path: rule, revision: f.note(rule).revision, content: '继续覆盖' }),
    /未完成/,
  )
  const h = await f.list(rule)
  assert.equal(h.versions.length, 1)
  assert.equal(h.recovery, '完成留版')
  f.save('tools/独立.md', '# 其他资产')
  const done = await f.call('recover', { path: rule, stamp: h.stamp })
  assert.equal(done.versions.length, 2)
  assert.equal(done.recovery, undefined)
  await f.call('recover', { path: rule, stamp: h.stamp }, 409)
  assert.equal((await f.list(rule)).versions.length, 2)
})

test('V6 整包切换失败恢复原状，只有重试成功才能登记恢复事件', async (t) => {
  const f = await book(t)
  const dir = f.full('library', 'budget')
  const v = (await f.name(skill, '稳定')).versions[0]
  write(join(dir, 'assets/extra.bin'), '保留')
  const before = fileList(dir)
  const { token } = await f.preview(skill, v.id)
  const rename = fs.renameSync
  const fault = t.mock.method(fs, 'renameSync', (from, to) => {
    if (from.endsWith('/new') && to === dir) throw Error('模拟切换失败')
    rename(from, to)
  })
  await f.call('commit', { token }, 500)
  fault.mock.restore()
  assert.deepEqual(fileList(dir), before)
  assert.ok((await f.list(skill)).versions.every((row) => !row.from))
  await f.restore(skill, v.id)
  assert.equal((await f.list(skill)).versions.at(-1).from, v.id)
  assert.ok(!fs.existsSync(join(dir, 'assets/extra.bin')))
})

test('V4/V5 单文件恢复保留所选执行位且不能影响同目录附件', async (t) => {
  const f = await book(t)
  write(join(f.root, rule), '可执行文档', 0o755)
  write(join(f.root, 'rules/image.png'), '仅外部引用')
  const id = (await f.name(rule, '带执行位')).versions[0].id
  fs.chmodSync(join(f.root, rule), 0o644)
  const preview = await f.preview(rule, id)
  assert.equal(preview.changes[0].action, 'mode')
  await f.call('commit', { token: preview.token })
  assert.equal(fs.statSync(join(f.root, rule)).mode & 0o111, 0o111)
  assert.equal(f.read('rules/image.png'), '仅外部引用')
})

test('V6 首次创建在发布和回滚前中断，须单独核对后再试，失败现场不虚构版本', async (t) => {
  const f = await book(t)
  const create = fs.linkSync,
    replace = fs.renameSync
  const stop = t.mock.method(fs, 'linkSync', (from, to) => {
    if (to === join(f.root, rule)) throw new Error('fail publish')
    create(from, to)
  })
  const rollback = t.mock.method(fs, 'renameSync', (from, to) => {
    if (to.endsWith('/records/' + hash(rule) + '.json')) throw new Error('fail rollback')
    replace(from, to)
  })
  assert.throws(() => f.save(rule, '未发布'), /fail rollback/)
  stop.mock.restore()
  rollback.mock.restore()
  const h = await f.list(rule)
  assert.deepEqual(h.versions, [])
  assert.equal(h.recovery, '确认尚未创建')
  assert.ok(!fs.existsSync(join(f.root, rule)))
  assert.throws(() => f.save(rule, '先检查'), /未完成/)
  f.save('tools/正常.md', '未受影响')
  assert.equal((await f.call('recover', { path: rule, stamp: h.stamp })).unpublished, true)
  await f.call('recover', { path: rule, stamp: h.stamp }, 409)
  await f.call('list', { path: rule }, 409)
  f.save(rule, '重试结果')
  assert.equal((await f.list(rule)).versions.length, 1)
})
