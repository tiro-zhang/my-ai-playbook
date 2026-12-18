import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import {
  fixture,
  write,
  header,
  post,
  fileList,
  item,
  incoming,
  outgoing,
} from './transfer-fixture.mjs'
import { skillSync } from '../server/skill-sync.mjs'

function prepare(t) {
  const f = fixture(t)
  for (const id of ['claude', 'dsh', 'cursor']) f.areas[id] = join(f.home, '.' + id, 'skills')
  return f
}
function change(sync, action, params) {
  const { token } = sync.toolPreview({ action, revision: sync.tools({}).revision, ...params })
  return sync.toolCommit({ token })
}
const custom = (label, path, write = false) => ({ label, path, icon: '◆', write })
const add = (sync, label, path, write) =>
  change(sync, 'add', custom(label, path, write)).tools.at(-1).id
const multi = (targets, ...names) => ({
  direction: 'export',
  targets,
  items: names.map((name) => item(name, 'library')),
})
const run = (sync, payload) => sync.commit({ token: sync.preview(payload).token }).results

test('预设只列出配置，默认来源不扩大，空库快捷导出与停用权限', (t) => {
  const { sync, pack, areas } = prepare(t)
  for (const id of Object.keys(areas).filter((id) => id !== 'library')) pack(id, id)
  const read = fs.readdirSync,
    seen = []
  t.mock.method(fs, 'readdirSync', (dir, ...args) => {
    seen.push(dir)
    return read(dir, ...args)
  })
  assert.equal(sync.tools({}).tools.length, 6)
  assert.deepEqual(seen, [])
  assert.deepEqual(
    sync.scan({}).items.map((r) => r.name),
    ['codex', 'agents'],
  )
  assert.ok(!seen.some((dir) => dir.startsWith(areas.claude)))
  pack('library', 'legacy')
  assert.equal(run(sync, outgoing(undefined, item('legacy', 'library')))[0].status, 'created')
  assert.deepEqual(fileList(join(areas.codex, 'legacy')), fileList(join(areas.library, 'legacy')))
  change(sync, 'disable', { id: 'codex' })
  assert.throws(() => sync.preview(outgoing('codex', item('legacy', 'library'))))
  assert.throws(() => sync.scan({ sources: ['codex'] }))
  assert.throws(() => sync.preview(multi(['project'], 'legacy')))
})

test('设置预览与激活、版本冲突、重启、撤销和外部配置修改', (t) => {
  const { base, root, home, sync, db, pack } = prepare(t)
  const path = 'local/skills',
    dir = join(home, path)
  fs.mkdirSync(dir, { recursive: true })
  pack('library', 'memo')
  const before = fileList(base)
  const req = { action: 'add', revision: '', ...custom('甲', path) }
  const first = sync.toolPreview(req)
  sync.toolCancel({ token: first.token })
  assert.throws(() => sync.toolCommit({ token: first.token }))
  assert.deepEqual(fileList(base), before)
  const second = sync.toolPreview(req)
  const id = add(sync, '甲', path)
  assert.throws(() => sync.toolCommit({ token: second.token }))
  assert.throws(() => sync.preview(multi([id], 'memo')))
  change(sync, 'edit', { id, ...custom('甲乙', path, true), icon: '★' })
  const restart = skillSync(root, db, home)
  assert.equal(restart.tools({}).tools.at(-1).active, false)
  assert.throws(() => restart.scan({ sources: [id] }))
  change(restart, 'activate', { id })
  const { token } = restart.preview(multi([id, 'cursor'], 'memo'))
  change(restart, 'disable', { id })
  assert.deepEqual(
    restart.commit({ token }).results.map((r) => r.status),
    ['failed', 'created'],
  )
  assert.deepEqual(fs.readdirSync(dir), [])
  change(restart, 'enable', { id })
  const file = join(root, '.playbook/skill-tools.json')
  const data = JSON.parse(fs.readFileSync(file))
  const live = restart.preview(multi([id], 'memo'))
  data.custom[0].label = '变更'
  fs.writeFileSync(file, JSON.stringify(data))
  assert.equal(restart.tools({}).tools.at(-1).active, false)
  assert.ok(restart.commit({ token: live.token }).results[0].error)
  assert.deepEqual(fs.readdirSync(dir), [])
  for (const bad of ['{', JSON.stringify({ ...data, version: 2 })]) {
    fs.writeFileSync(file, bad)
    assert.throws(() => restart.tools({}), /损坏/)
    assert.equal(fs.readFileSync(file, 'utf8'), bad)
  }
})

test('自定义目录拒绝非专用、嵌套、越界、链接和敏感区，登记不读取正文', async (t) => {
  const { home, root, base, sync, db, listen } = prepare(t)
  const path = 'local/skills',
    dir = join(home, path)
  write(join(dir, 'demo/SKILL.md'), header('demo'))
  write(join(home, 'mixed/file.txt'), 'private')
  for (const p of ['.ssh', '.codex/plugins/skills', 'local/other'])
    fs.mkdirSync(join(home, p), { recursive: true })
  fs.symlinkSync(dir, join(home, 'link'))
  const read = fs.readFileSync
  t.mock.method(fs, 'readFileSync', (p, ...args) => {
    assert.notEqual(p, join(dir, 'demo/SKILL.md'))
    return read(p, ...args)
  })
  const id = add(sync, '甲', path, true)
  for (const p of [
    '',
    '~',
    '/',
    '..',
    '~/../',
    'link',
    'mixed',
    'absent',
    '.ssh',
    '.codex/plugins/skills',
    'local',
    path + '/demo',
    '~/.dsh/skills/inner',
    '~/local/other/../skills',
  ])
    assert.throws(() => add(sync, '乙', p), p)
  const nested = skillSync(root, db, base)
  assert.throws(() => add(nested, '乙', 'book/skills'), /工作台/)
  const url = await listen()
  const req = { action: 'add', revision: sync.tools({}).revision, ...custom('乙', 'local/other') }
  assert.equal((await post(url, 'skill-sync/toolPreview', req, 'https://example.org')).status, 403)
  const { token } = await (await post(url, 'skill-sync/toolPreview', req)).json()
  assert.equal((await post(url, 'skill-sync/commit', { token })).status, 409)
  assert.equal((await post(url, 'skill-sync/toolCommit', { token })).status, 200)
  assert.equal((await post(url, 'skill-sync/toolCommit', { token })).status, 409)
  for (const [route, payload] of [
    ['scan', { sources: [id] }],
    ['scan', { sources: [dir] }],
    ['preview', { ...multi(['codex'], 'demo'), target: 'agents' }],
  ]) {
    const result = await post(url, 'skill-sync/' + route, payload)
    assert.equal(result.status, 400)
    assert.ok(!(await result.text()).includes(base))
  }
})

test('扫描按根去重，链接只匹配已选同名普通包，独立版本保留', (t) => {
  const { sync, areas, pack } = prepare(t)
  const direct = pack('agents', 'demo')
  pack('codex', 'demo')
  pack('library', 'only-here')
  pack('dsh', 'demo')
  write(join(areas.dsh, 'flat.md'), header('flat'))
  const alias = add(sync, '别名', '.agents/skills')
  fs.mkdirSync(areas.claude, { recursive: true })
  const link = join(areas.claude, 'demo')
  fs.symlinkSync('../../.agents/skills/demo', link)
  fs.symlinkSync(direct, join(areas.claude, 'wrong'))
  fs.symlinkSync('cycle', join(areas.claude, 'cycle'))
  fs.symlinkSync('wrong', join(areas.claude, 'chain'))
  fs.symlinkSync('gone', join(areas.claude, 'missing'))
  const read = fs.readdirSync,
    seen = []
  t.mock.method(fs, 'readdirSync', (path, ...rest) => {
    seen.push(path)
    return read(path, ...rest)
  })
  const first = sync.scan({ sources: ['claude'] })
  assert.ok(first.items.every((i) => i.error))
  assert.ok(!seen.includes(areas.agents))
  seen.length = 0
  const all = sync.scan({
    sources: ['agents', alias, 'claude', 'dsh', 'codex', 'cursor'],
    inventory: true,
  })
  assert.equal(seen.filter((p) => p === areas.agents).length, 1)
  assert.ok(!seen.includes(link))
  assert.deepEqual(all.library, ['only-here'])
  assert.equal(all.items.filter((i) => i.name === 'demo').length, 3)
  assert.deepEqual(all.items.find((i) => i.root === 'agents').aliases, [alias, 'claude'])
  assert.equal(all.errors[0].error, '目录不存在')
  assert.match(all.items.find((i) => i.name === 'flat.md').error, /单文件/)
  fs.unlinkSync(link)
  fs.symlinkSync(direct, link)
  assert.ok(sync.scan({ sources: ['agents', 'claude'] }).items[0].aliases.includes('claude'))
  assert.equal(run(sync, incoming(item('demo', 'agents')))[0].status, 'created')
  const request = multi(['agents'], 'demo')
  request.items[0].ack = true
  request.items[0].overwrite = true
  write(join(areas.library, 'demo/new'), 'draft')
  const preview = sync.preview(request)
  assert.ok(preview.items[0].related.includes('Claude Code'))
  fs.unlinkSync(link)
  assert.equal(sync.commit({ token: preview.token }).results[0].status, 'conflict')
  assert.ok(!fs.existsSync(join(direct, 'new')))
})

test('共享目标合并、独立鉴权、一次发布、链接不替换、移除不卸载', (t) => {
  const { home, sync, areas, full } = prepare(t)
  const dir = join(home, 'local')
  fs.mkdirSync(dir)
  const a = add(sync, '甲', 'local', true),
    b = add(sync, '乙', 'local', true),
    c = add(sync, '丙', 'local')
  const original = full('library', 'daily')
  assert.throws(() => sync.preview(multi([c], 'daily')))
  const input = multi([a, b], 'daily')
  assert.equal(run(sync, input)[0].status, 'skipped')
  input.items[0].ack = true
  const plan = sync.preview(input)
  assert.equal(plan.items.length, 1)
  assert.deepEqual(plan.items[0].related, ['甲', '乙', '丙'])
  const dest = join(dir, 'daily'),
    rename = fs.renameSync
  let count = 0
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === dest) count++
    return rename(from, to)
  })
  const results = sync.commit({ token: plan.token }).results
  assert.equal(count, 1)
  assert.deepEqual(results[0].targets, [a, b])
  assert.deepEqual(fileList(dest), fileList(original))
  fs.mkdirSync(areas.claude, { recursive: true })
  fs.symlinkSync(dest, join(areas.claude, 'daily'))
  assert.equal(run(sync, multi(['claude'], 'daily'))[0].status, 'blocked')
  assert.equal(fs.readlinkSync(join(areas.claude, 'daily')), dest)
  change(sync, 'remove', { id: a })
  assert.deepEqual(fileList(dest), fileList(original))
  assert.equal(sync.scan({ sources: [b] }).items[0].status, 'same')
})

test('多目标独立覆盖，差异与旧计划不可复用，排除不写', (t) => {
  const { sync, pack, areas } = prepare(t)
  pack('library', 'one')
  pack('library', 'two')
  const a = pack('claude', 'one', 'A'),
    b = pack('cursor', 'one', 'B')
  pack('cursor', 'two')
  write(join(a, 'local'), 'A')
  write(join(b, 'local'), 'B')
  const old = fileList(b)
  const request = multi(['claude', 'cursor'], 'one', 'two')
  const plan = sync.preview(request)
  assert.equal(plan.items.length, 4)
  assert.ok(plan.items[0].changes.some((c) => c.path === 'local' && c.action === 'remove'))
  assert.throws(() => sync.diff({ token: plan.token, id: 'library/one/dsh', path: 'SKILL.md' }))
  const items = plan.items.map(({ name, root, targets, to }) => ({
    name,
    root,
    targets,
    overwrite: name === 'one' && to === 'claude',
    excluded: name === 'two' && to === 'claude',
  }))
  const next = sync.preview({ ...request, items, previous: plan.token })
  assert.throws(() => sync.commit({ token: plan.token }))
  assert.deepEqual(
    sync.commit({ token: next.token }).results.map((r) => r.status),
    ['updated', 'skipped', 'skipped', 'skipped'],
  )
  assert.deepEqual(fileList(b), old)
  assert.equal(fileList(join(areas.claude, 'two')), null)
  assert.deepEqual(fileList(a), fileList(join(areas.library, 'one')))
})

test('缺失预设批内复用，抢建、目标替换、格式和占用独立拦截', (t) => {
  const { sync, areas, pack } = prepare(t)
  const old = pack('library', 'a')
  write(join(old, 'SKILL.md'), '---\nname: a\n---\n# A')
  pack('library', 'b')
  pack('library', 'c')
  write(join(areas.cursor, 'c'), '保留')
  const plan = sync.preview(multi(['dsh', 'claude', 'cursor'], 'a', 'b', 'c'))
  assert.equal(fileList(areas.dsh), null)
  fs.mkdirSync(areas.claude, { recursive: true })
  const results = sync.commit({ token: plan.token }).results
  assert.deepEqual(
    results.map((r) => r.status),
    [
      'blocked',
      'conflict',
      'created',
      'created',
      'conflict',
      'created',
      'created',
      'conflict',
      'blocked',
    ],
  )
  const next = sync.preview(multi(['claude', 'dsh'], 'b'))
  fs.renameSync(areas.claude, areas.claude + '-old')
  fs.mkdirSync(areas.claude)
  assert.deepEqual(
    sync.commit({ token: next.token }).results.map((r) => r.status),
    ['conflict', 'skipped'],
  )
})

test('独立目标发生发布故障后恢复旧包，重试只处理失败组合', (t) => {
  const { sync, areas, pack } = prepare(t)
  pack('library', 'demo')
  const original = pack('claude', 'demo', 'old')
  const before = fileList(original)
  const request = multi(['cursor', 'claude', 'dsh'], 'demo')
  request.items[0].overwrite = true
  pack('dsh', 'demo')
  const rename = fs.renameSync
  const mock = t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === original && from.endsWith('/new')) throw Error('copy fault')
    return rename(from, to)
  })
  assert.deepEqual(
    run(sync, request).map((r) => r.status),
    ['created', 'failed', 'skipped'],
  )
  assert.deepEqual(fileList(original), before)
  const winner = fs.statSync(join(areas.cursor, 'demo')).ino
  mock.mock.restore()
  assert.equal(run(sync, { ...request, targets: ['claude'] })[0].status, 'updated')
  assert.equal(fs.statSync(join(areas.cursor, 'demo')).ino, winner)
})

test('窗口间改换目录后拒绝旧清单，预设停用后再启用不能恢复旧确认', (t) => {
  const { sync, pack, home, areas } = prepare(t)
  pack('library', 'draft')
  for (const path of ['before', 'after']) fs.mkdirSync(join(home, path))
  const id = add(sync, '甲', 'before', true)
  const revision = sync.tools({}).revision
  const old = sync.preview(multi(['cursor'], 'draft'))
  change(sync, 'edit', { id, ...custom('甲', 'after', true) })
  assert.throws(() => sync.preview({ ...multi([id], 'draft'), revision }), { status: 409 })
  assert.throws(() => sync.scan({ sources: [id], revision }), { status: 409 })
  change(sync, 'disable', { id: 'cursor' })
  change(sync, 'enable', { id: 'cursor' })
  assert.equal(sync.commit({ token: old.token }).results[0].status, 'conflict')
  assert.equal(fileList(areas.cursor), null)
})

test('自定义根中断恢复，重新激活后阻止同名发布，不影响其他包', (t) => {
  const { sync, pack, home, root, db } = prepare(t)
  const dir = join(home, 'helper')
  fs.mkdirSync(dir)
  const id = add(sync, '甲', 'helper', true)
  pack('library', 'one')
  pack('library', 'two')
  const work = join(dir, '.playbook-sync-00000000-0000-0000-0000-000000000000')
  write(join(work, 'state.json'), JSON.stringify({ name: 'one', phase: 'publish' }))
  const restart = skillSync(root, db, home)
  change(restart, 'activate', { id })
  assert.equal(restart.scan({ sources: [id] }).pending.length, 1)
  assert.deepEqual(
    run(restart, multi([id], 'one', 'two')).map((i) => i.status),
    ['blocked', 'created'],
  )
  assert.ok(fs.existsSync(join(work, 'state.json')))
})

test('单目标旧请求和多目标都不能绕过通用目录共享确认', (t) => {
  const { sync, pack } = prepare(t)
  pack('library', 'daily')
  const dest = pack('agents', 'daily', 'original')
  const before = fileList(dest)
  for (const target of [{ target: 'agents' }, { targets: ['agents'] }]) {
    const request = { direction: 'export', ...target, items: [item('daily', 'library', true)] }
    const plan = sync.preview(request)
    assert.equal(plan.items[0].shared, true)
    assert.equal(sync.commit({ token: plan.token }).results[0].status, 'skipped')
    assert.deepEqual(fileList(dest), before)
  }
})
