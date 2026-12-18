import fs from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import test from 'node:test'
import { inspect, setFields, setState, transferText } from '../shared/markdown.mjs'
import { locked } from '../server/operations.mjs'
import { skillSync } from '../server/skill-sync.mjs'
import {
  fixture,
  write,
  fileList,
  header,
  item,
  incoming,
  outgoing,
  apply,
  post,
} from './transfer-fixture.mjs'

test('默认来源、可选来源和嵌套样例只读，同名包不自动决定归属', (t) => {
  const { base, areas, pack, full, sync } = fixture(t)
  full('codex', 'red')
  pack('project', 'custom')
  pack('codex', '.system')
  const before = fileList(base)
  const first = sync.scan({})
  assert.deepEqual(
    first.items.map((i) => i.name),
    ['red'],
  )
  assert.deepEqual(
    first.errors.map((e) => e.root),
    ['agents'],
  )
  const [row] = first.items
  assert.equal(row.count, 8)
  assert.equal(row.description, '本地 样例')
  assert.equal(row.status, 'new')
  assert.equal(row.entries.find((e) => e.path === 'scripts/run.sh').exec, 0o111)
  assert.ok(row.entries.some((e) => e.path === 'empty' && e.type === 'dir'))
  assert.equal(
    row.size,
    Object.values(fileList(join(areas.codex, 'red'))).reduce(
      (n, f) => n + (Array.isArray(f) ? f[1].length / 2 : 0),
      0,
    ),
  )
  assert.deepEqual(
    sync.scan({ sources: ['project'] }).items.map((i) => i.name),
    ['custom'],
  )
  const { token } = sync.preview(incoming(item('red')))
  sync.cancel({ token })
  assert.throws(() => sync.commit({ token }), { status: 409 })
  assert.deepEqual(fileList(base), before)
  pack('agents', 'red')
  assert.throws(() => sync.preview(incoming(item('red'), item('red', 'agents'))), /同名/)
  assert.equal(sync.scan({}).items.length, 2)
  assert.throws(() => sync.preview(incoming()), /选择/)
  assert.throws(() => sync.scan({ sources: ['/tmp'] }))
  assert.throws(() => sync.preview(outgoing('project', item('red', 'library'))))
})

test('虚构完整包双向往返，入口管理信息留在库内，脚本和二进制逐字节一致', (t) => {
  const { root, base, areas, db, full, pack, sync } = fixture(t)
  const dir = full('codex', 'tools-v1')
  const original = fileList(dir)
  pack('agents', 'green')
  pack('codex', 'untouched')
  const results = apply(sync, incoming(item('tools-v1'), item('green', 'agents')))
  assert.deepEqual(
    results.map((r) => r.status),
    ['created', 'created'],
  )
  assert.equal(db.list().notes.length, 2)
  const n = db.list().notes.find((n) => n.path.includes('tools-v1'))
  assert.equal(n.info.description, '本地 样例')
  db.favorite({ path: n.path, active: true })
  const content = setFields(setState(n.content, '需复查'), { tags: ['评审'] })
  db.save({ ...n, content })
  assert.equal(sync.scan({}).items.find((i) => i.name === 'tools-v1').status, 'same')
  const time = fs.statSync(join(root, n.path)).mtimeMs
  assert.equal(apply(sync, incoming(item('tools-v1', 'codex', true)))[0].status, 'skipped')
  assert.equal(fs.statSync(join(root, n.path)).mtimeMs, time)
  assert.equal(
    apply(sync, outgoing('agents', { ...item('tools-v1', 'library'), ack: true }))[0].status,
    'created',
  )
  assert.deepEqual(fileList(join(areas.agents, 'tools-v1')), original)
  assert.deepEqual(fileList(dir), original)
  write(join(dir, 'SKILL.md'), header('tools-v1', '# 新版\n'))
  assert.equal(apply(sync, incoming(item('tools-v1', 'codex', true)))[0].status, 'updated')
  const edited = db.list().notes.find((r) => r.path === n.path)
  assert.deepEqual(edited.info.tags, ['评审'])
  assert.equal(edited.info.state, '需复查')
  assert.equal(edited.info.title, '新版')
  assert.deepEqual(db.list().favorites, [n.path])
  assert.ok(!fs.existsSync(join(base, 'executed')))
  assert.equal(apply(sync, outgoing('codex', item('green', 'library')))[0].status, 'created')
  assert.ok(!fs.existsSync(join(areas.library, 'untouched')))
})

test('只更新资源也会使旧编辑基准失效，保留原有入口、创建时间、收藏与浏览身份', (t) => {
  const { pack, db, sync } = fixture(t)
  const body = '# 同一篇\n'
  const local = pack('codex', 'resource-only', body)
  const kept = pack('library', 'resource-only', body + '\n\n<!-- playbook-status: 需复查 -->\n')
  write(join(local, 'script.sh'), 'new')
  const before = db.list().notes[0]
  db.favorite({ path: before.path, active: true, revision: before.revision })
  const request = incoming(item('resource-only', 'codex', true))
  const plan = sync.preview(request)
  assert.deepEqual(
    plan.items[0].changes.map((e) => e.path),
    ['script.sh'],
  )
  assert.equal(sync.commit({ token: plan.token }).results[0].status, 'updated')
  const {
    notes: [after],
    favorites,
  } = db.list()
  assert.equal(after.content, before.content)
  assert.equal(after.created, before.created)
  assert.deepEqual(favorites, [before.path])
  assert.equal(after.generation, before.generation)
  assert.notEqual(after.revision, before.revision)
  assert.throws(() => db.save({ ...before, content: before.content + '旧草稿' }), { status: 409 })
  assert.throws(() => db.favorite({ ...before, active: false }), { status: 409 })
  const saved = db.save({ ...after, content: after.content.replace('同一篇', '已合并') })
  assert.equal(saved.revision, db.list().notes[0].revision)
  assert.equal(fs.readFileSync(join(kept, 'script.sh'), 'utf8'), 'new')
})

test('YAML 扩展与围栏原样保留，拒绝重复、错误版本及位置错误的管理注释', (t) => {
  const { pack, sync } = fixture(t)
  const code = '```md\n<!-- playbook:v7 {} -->\n<!-- playbook-status: 待验证 -->\n```\n'
  const raw = header('foo', '# 说明\n\n' + code + '工具 · 已验证 · 最近验证 记录\n').replaceAll(
    '\n',
    '\r\n',
  )
  assert.equal(
    transferText(setFields(setState(raw, '已验证'), { scenes: ['写作'] }), null, true),
    raw,
  )
  for (const bad of [
    '<!-- playbook:v2 {} -->',
    '<!-- playbook:v1 {} -->\n<!-- playbook:v1 {} -->',
    '# 标题\n\n<!-- playbook:v1 {} -->',
    '<!-- playbook-status: 未知 -->',
    '<!-- playbook-status: 已验证 -->\n\n<!-- playbook-status: 待验证 -->',
  ]) {
    assert.throws(() => transferText(header('foo', bad), null, true))
  }
  const bad = pack('codex', 'bad')
  for (const entry of [
    'name: other',
    'name: bad\nname: bad',
    'name: [bad',
    'name: bad\ndescription: [x]',
  ]) {
    write(join(bad, 'SKILL.md'), '---\n' + entry + '\n---\n')
    assert.equal(sync.scan({}).items[0].status, 'blocked')
  }
  write(join(bad, 'SKILL.md'), '---\nname: "bad"\n---\n')
  assert.equal(sync.scan({}).items[0].description, '未填写')
})

test('未闭合围栏或注释不能吞掉保留的状态，导出的正文逐字不变', () => {
  const path = 'skills/draft/SKILL.md'
  const prior = setFields(setState(header('draft'), '需复查'), { tags: ['内部'] })
  for (const raw of [
    header('draft', '```sh\n# 仍在编辑'),
    header('draft', '<!-- 仍在编辑\n').replaceAll('\n', '\r\n'),
    header('draft', '\n~~~md\n<!-- playbook-status: 已验证 -->\r\n'),
    header('draft', ''),
  ]) {
    for (const text of [
      transferText(raw, prior, false),
      setState(setFields(raw, { tags: ['内部'] }), '需复查'),
    ]) {
      assert.equal(inspect(path, text).state, '需复查')
      assert.deepEqual(inspect(path, text).tags, ['内部'])
      assert.equal(transferText(text, null, true), raw)
    }
  }
})

test('独有文件、权限和内容变化须逐项覆盖。二进制仅显示摘要，重放与替换选择无效', (t) => {
  const { full, sync, pack, areas } = fixture(t)
  const old = full('library', 'tool')
  const fresh = full('codex', 'tool')
  fs.chmodSync(join(old, 'scripts/run.sh'), 0o644)
  assert.deepEqual(
    sync.scan({}).items[0].changes.map((c) => c.action),
    ['mode'],
  )
  write(join(old, 'local.md'), '本地独有')
  write(join(fresh, 'assets/pixel.bin'), Buffer.from([0, 88, 2]))
  const same = pack('library', 'same')
  pack('codex', 'same')
  pack('codex', 'new')
  pack('codex', 'skip')
  pack('library', 'skip', '# 保留')
  const before = fileList(old)
  const { token, items } = sync.preview(incoming(item('tool')))
  const row = items[0]
  assert.equal(row.action, 'skip')
  assert.ok(row.changes.some((x) => x.action === 'remove' && x.path === 'local.md'))
  assert.deepEqual(sync.diff({ token, id: row.id, path: 'local.md' }), {
    before: { text: '本地独有' },
    after: null,
  })
  assert.ok(sync.diff({ token, id: row.id, path: 'assets/pixel.bin' }).after.binary)
  assert.throws(() => sync.diff({ token, id: row.id, path: '../../outside' }))
  assert.equal(sync.commit({ token }).results[0].status, 'skipped')
  assert.throws(() => sync.commit({ token }), { status: 409 })
  assert.deepEqual(fileList(old), before)
  const time = fs.statSync(same).mtimeMs
  const batch = apply(
    sync,
    incoming(item('new'), item('same'), item('tool', 'codex', true), item('skip')),
  )
  assert.deepEqual(
    batch.map((x) => x.status),
    ['created', 'skipped', 'updated', 'skipped'],
  )
  assert.deepEqual(fileList(old), fileList(fresh))
  assert.equal(fs.statSync(same).mtimeMs, time)
  assert.ok(fs.readFileSync(join(areas.library, 'skip/SKILL.md'), 'utf8').includes('保留'))
})

test('链接、硬链接、特殊文件、路径越界、非法占用与来源重叠均不写入', (t) => {
  const { base, pack, areas, root, db, sync } = fixture(t)
  const dir = pack('codex', 'blocked')
  const outside = join(base, 'private')
  write(outside, '保留')
  for (const create of [
    (p) => fs.symlinkSync(outside, p),
    (p) => fs.linkSync(outside, p),
    (p) => {
      assert.equal(spawnSync('mkfifo', [p]).status, 0)
    },
  ]) {
    const p = join(dir, 'bad')
    create(p)
    assert.equal(sync.scan({}).items[0].status, 'blocked')
    assert.throws(() => sync.preview(incoming(item('blocked'))))
    fs.unlinkSync(p)
  }
  for (const name of ['.system', '../blocked', '/outside', 'a/b', 'BAD'])
    assert.throws(() => sync.preview(incoming(item(name))))
  const other = pack('library', 'REVIEW')
  const keep = fileList(other)
  pack('codex', 'review')
  assert.throws(() => sync.preview(incoming(item('review', 'codex', true))), /大小写/)
  assert.deepEqual(fileList(other), keep)
  write(join(areas.library, 'blocked'), 'other')
  assert.throws(() => sync.preview(incoming(item('blocked', 'codex', true))))
  fs.unlinkSync(join(areas.library, 'blocked'))
  write(join(areas.library, 'blocked/x'), 'other')
  assert.throws(() => sync.preview(incoming(item('blocked', 'codex', true))))
  fs.symlinkSync(join(areas.codex, '..'), join(root, '.agents'))
  assert.ok(sync.scan({ sources: ['project'] }).errors.length)
  assert.ok(skillSync(root, db, root).scan({ sources: ['agents'] }).errors.length)
  assert.equal(fs.readFileSync(outside, 'utf8'), '保留')
})

test('预览后来源消失、目标抢占与资源变化，成功项不重复提交', (t) => {
  const { pack, areas, sync, db, root, home } = fixture(t)
  const a = pack('codex', 'a'),
    b = pack('codex', 'b')
  pack('codex', 'c')
  pack('codex', 'd')
  const { token } = sync.preview(incoming(...['a', 'b', 'c', 'd'].map((x) => item(x))))
  fs.renameSync(a, a + '-moved')
  write(join(b, 'file'), 'changed')
  pack('library', 'c', '# 保留')
  assert.throws(() => sync.commit({ token, items: [] }))
  assert.throws(() => skillSync(root, db, home).commit({ token }))
  assert.deepEqual(
    sync.commit({ token }).results.map((r) => r.status),
    ['conflict', 'conflict', 'conflict', 'created'],
  )
  assert.equal(db.list().notes.length, 2)
  const winner = join(areas.library, 'd')
  const before = fs.statSync(winner).mtimeMs
  assert.equal(apply(sync, incoming(item('b')))[0].status, 'created')
  assert.equal(fs.statSync(winner).mtimeMs, before)
  locked(root, () =>
    assert.throws(() => db.save({ path: 'prompts/test.md', content: 'x' }), { status: 409 }),
  )
})

test('读取权限中断按失败报告，源文件被移走按版本冲突报告', (t) => {
  const { pack, sync, areas } = fixture(t)
  const dir = pack('codex', 'read-error')
  const gone = pack('codex', 'missing')
  const { token } = sync.preview(incoming(item('read-error'), item('missing')))
  fs.renameSync(gone, gone + '-moved')
  const open = fs.openSync
  t.mock.method(fs, 'openSync', (path, ...args) => {
    if (path === join(dir, 'SKILL.md')) throw Object.assign(Error(dir), { code: 'EACCES' })
    return open(path, ...args)
  })
  const { results } = sync.commit({ token })
  assert.deepEqual(
    results.map((r) => r.status),
    ['failed', 'conflict'],
  )
  assert.match(results[0].error, /读写失败/)
  assert.equal(results[0].error.includes(dir), false)
  assert.equal(fileList(areas.library), null)
})

test('整包发布中断：暂存失败保留原件，切换失败恢复，第三方占用保留可定位备份', (t) => {
  const { pack, full, areas, sync } = fixture(t)
  const old = pack('library', 'red', '# 重要旧版')
  const before = fileList(old)
  full('codex', 'red')
  const payload = incoming(item('red', 'codex', true))
  const realWrite = fs.writeFileSync
  const writing = t.mock.method(fs, 'writeFileSync', function (file, ...args) {
    if (typeof file === 'string' && file.endsWith('/new/SKILL.md')) throw Error('copy')
    return realWrite(file, ...args)
  })
  const err = apply(sync, payload)[0]
  assert.equal(err.status, 'failed')
  assert.match(err.error, /暂存/)
  assert.deepEqual(fileList(old), before)
  writing.mock.restore()
  // Simulate the user's recovery check before starting a separate fault injection.
  const pending = sync.scan({}).pending.find((p) => p.root === 'library')
  assert.ok(pending)
  assert.throws(() => sync.preview(payload), /待恢复/)
  fs.rmSync(join(areas.library, pending.path), { recursive: true })
  const rename = fs.renameSync
  let interrupt = false
  t.mock.method(fs, 'renameSync', function (from, to) {
    if (from.endsWith('/new') && to === old) {
      if (interrupt) write(join(to, 'unrelated'), '其他程序')
      throw Error('fault')
    }
    return rename(from, to)
  })
  assert.equal(apply(sync, payload)[0].status, 'failed')
  assert.deepEqual(fileList(old), before)
  interrupt = true
  const failed = apply(sync, payload)[0]
  assert.match(failed.error, /previous/)
  const id = failed.error.match(/\.playbook-sync-[a-f0-9-]{36}/)[0]
  assert.deepEqual(fileList(join(areas.library, id, 'previous')), before)
  assert.equal(fs.readFileSync(join(old, 'unrelated'), 'utf8'), '其他程序')
  assert.ok(sync.scan({}).pending.some((p) => p.path === id))
})

test('预览可撤销、可过期，HTTP 同源、方向与目标约束，返回内容不含绝对路径和脚本', async (t) => {
  const { full, listen, base, areas, sync } = fixture(t)
  full('codex', 'red')
  const url = await listen()
  const before = fileList(base)
  const scan = await post(url, 'skill-sync/scan', {})
  assert.equal(scan.status, 200)
  const text = await scan.text()
  assert.ok(!text.includes(base) && !text.includes('touch ') && !text.includes('#!/bin/sh'))
  assert.equal((await post(url, 'skill-sync/scan', {}, 'https://example.org')).status, 403)
  assert.equal((await post(url, 'skill-sync/scan', { sources: ['/etc'] })).status, 400)
  const selection = incoming(item('red'))
  const one = await (await post(url, 'skill-sync/preview', selection)).json()
  const two = await (
    await post(url, 'skill-sync/preview', { ...selection, previous: one.token })
  ).json()
  assert.equal((await post(url, 'skill-sync/commit', { token: one.token })).status, 409)
  assert.equal(
    (await post(url, 'skill-sync/commit', { token: two.token, target: 'agents' })).status,
    400,
  )
  assert.equal(
    (await post(url, 'skill-sync/commit', { token: two.token }, 'https://example.org')).status,
    403,
  )
  assert.equal((await post(url, 'skill-sync/cancel', { token: two.token })).status, 200)
  assert.equal((await post(url, 'skill-sync/commit', { token: two.token })).status, 409)
  assert.deepEqual(fileList(base), before)
  const { token } = sync.preview(selection)
  const now = Date.now()
  t.mock.method(Date, 'now', () => now + 11 * 60 * 1000)
  assert.throws(() => sync.commit({ token }), { status: 409 })
  assert.equal(fileList(areas.library), null)
})

test('暂存校验失败不切换目标，发布后回读失败回滚已确认的旧目录', (t) => {
  const { pack, sync } = fixture(t)
  const old = pack('library', 'red', '# 保留')
  const before = fileList(old)
  pack('codex', 'red')
  const selection = incoming(item('red', 'codex', true))
  const rename = fs.renameSync
  const read = fs.readdirSync
  let simulateAfter = false,
    installed = false
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (from.endsWith('/new') && to === old) installed = true
    return rename(from, to)
  })
  t.mock.method(fs, 'readdirSync', (path, ...args) => {
    if (!simulateAfter && path.endsWith('/new')) {
      simulateAfter = true
      throw Error('staging read interrupted')
    }
    if (installed && path === old) {
      installed = false
      throw Error('publication read interrupted')
    }
    return read(path, ...args)
  })
  for (let i = 0; i < 2; i++) {
    assert.equal(apply(sync, selection)[0].status, 'failed')
    assert.deepEqual(fileList(old), before)
  }
})

test('第二个工作台进程不能在同一项目写锁内发布文件', (t) => {
  const { root } = fixture(t)
  const lib = new URL('../server/library.mjs', import.meta.url).href
  const result = locked(root, () =>
    spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        'import {library} from ' +
          JSON.stringify(lib) +
          ';try{library(process.argv[1]).save({path:"prompts/lock.md",content:"test"})}catch(e){console.log(e.status)}',
        root,
      ],
      { encoding: 'utf8' },
    ),
  )
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.stdout.trim(), '409')
  assert.ok(!fs.existsSync(join(root, 'prompts/lock.md')))
})
