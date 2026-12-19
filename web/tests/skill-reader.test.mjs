import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { assetTrash } from '../server/trash.mjs'
import { apply, fileList, fixture, incoming, item, post, write } from './transfer-fixture.mjs'

function prepare(t) {
  const f = fixture(t)
  const assets = assetTrash(f.root, f.db)
  const path = 'skills/shot/SKILL.md'
  const personal = () => {
    const { revision } = f.db.list().notes.find((n) => n.path === path)
    return { path, revision, packageVersion: assets.files({ path, revision }).packageVersion }
  }
  return { ...f, assets, path, personal, read: assets['skill-file'] }
}

test('S1/S2 旧包及多层目录各一项，列表不遍历附件，读取仅匹配清单原路径', (t) => {
  const { base, db, full, pack, assets, path, personal, read } = prepare(t)
  const dir = full('library', 'shot')
  pack('library', 'other')
  write(join(dir, '资料/中文.md'), '甲')
  write(join(dir, '模板/中文.md'), '乙')
  const before = fileList(base)
  const list = fs.readdirSync,
    calls = []
  const mock = t.mock.method(fs, 'readdirSync', (path, ...args) => {
    calls.push(path)
    return list(path, ...args)
  })
  assert.equal(db.list().notes.length, 2)
  assert.ok(!calls.some((p) => p.startsWith(dir + '/')))
  mock.mock.restore()
  assert.equal(assets.files({ path: 'skills/other/SKILL.md' }).count, 1)
  const pin = personal()
  assert.equal(assets.files({ path }).packageVersion, pin.packageVersion)
  assert.equal(read({ ...pin, file: '资料/中文.md' }).text, '甲')
  assert.equal(read({ ...pin, file: '模板/中文.md' }).text, '乙')
  assert.match(read({ ...pin, file: 'evals/fixtures/mock/SKILL.md' }).text, /name: mock/)
  for (const file of [
    '资料',
    '../other/SKILL.md',
    '资料/../模板/中文.md',
    '/etc/hosts',
    '%2e%2e/x',
    '不存在.md',
  ])
    assert.throws(() => read({ ...pin, file }))
  assert.throws(() => read({ ...pin, path: 'skills/other/SKILL.md', file: 'SKILL.md' }))
  assert.deepEqual(fileList(base), before)
  fs.unlinkSync(join(dir, '模板/中文.md'))
  assert.throws(() => read({ ...pin, file: '资料/中文.md' }), { status: 409 })
  const changed = personal()
  write(join(dir, '资料/中文.md'), '新版本')
  assert.throws(() => read({ ...changed, file: '资料/中文.md' }), { status: 409 })
})

test('S3 Markdown、源码、二进制与无效文本的边界，执行文件始终只读', (t) => {
  const { base, full, personal, read } = prepare(t)
  const dir = full('library', 'shot')
  const target = join(dir, '范围.md')
  for (const size of [
    2 ** 20 - 1,
    2 ** 20,
    2 ** 20 + 1,
    8 * 2 ** 20 - 1,
    8 * 2 ** 20,
    8 * 2 ** 20 + 1,
  ]) {
    write(target, Buffer.alloc(size, 65))
    const result = read({ ...personal(), file: '范围.md' })
    assert.equal(result.size, size)
    if (size > 8 * 2 ** 20) {
      assert.match(result.reason, /8 MiB/)
      assert.ok(!('text' in result))
    } else {
      assert.equal(result.text.length, size)
      assert.equal(result.markdown, size <= 2 ** 20)
    }
  }
  for (const data of [Buffer.of(0xe2, 0x81), Buffer.of(0), Buffer.of(1, 2, 3)]) {
    write(target, data)
    const result = read({ ...personal(), file: '范围.md' })
    assert.ok(result.reason && !('text' in result))
  }
  const script = read({ ...personal(), file: 'scripts/run.sh' })
  assert.equal(script.markdown, false)
  assert.equal(script.text, fs.readFileSync(join(dir, 'scripts/run.sh'), 'utf8'))
  assert.ok(!fs.existsSync(join(base, 'executed')))
})

test('S3 符号链接、硬链接、FIFO 和父目录替换拒绝读取，原入口仍可见', (t) => {
  const { base, db, full, assets, path, personal, read } = prepare(t)
  const dir = full('library', 'shot')
  const outside = join(base, 'private')
  write(outside, '库外内容')
  const file = join(dir, 'bad')
  for (const create of [
    () => fs.symlinkSync(outside, file),
    () => fs.linkSync(outside, file),
    () => execFileSync('mkfifo', [file]),
  ]) {
    const pin = personal()
    create()
    assert.throws(() => assets.files({ path }), /链接|特殊文件/)
    assert.throws(() => read({ ...pin, file: 'bad' }))
    assert.equal(db.list().notes[0].path, path)
    fs.unlinkSync(file)
  }
  const pin = personal()
  fs.renameSync(join(dir, 'references'), join(base, 'references'))
  fs.symlinkSync(base, join(dir, 'references'))
  assert.throws(() => read({ ...pin, file: 'references/private' }))
})

test('S3 本机接口要求同源、入口和整包版本，旧调用仍可列出目录', async (t) => {
  const { listen, full, path, personal } = prepare(t)
  full('library', 'shot')
  const url = await listen(),
    pin = personal(),
    req = { ...pin, file: 'references/start.md' }
  for (const action of ['assets/files', 'assets/skill-file'])
    assert.equal(
      (await post(url, action, action.endsWith('files') ? { path } : req, 'http://example.invalid'))
        .status,
      403,
    )
  assert.ok((await post(url, 'assets/files', { path })).ok)
  assert.equal((await post(url, 'assets/files', { path, revision: 'stale' })).status, 409)
  for (const data of [
    { path, file: req.file },
    { ...req, revision: 'bad' },
    { ...req, packageVersion: 'bad' },
    { ...req, body: '注入' },
  ])
    assert.ok(!(await post(url, 'assets/skill-file', data)).ok)
  assert.equal((await (await post(url, 'assets/skill-file', req)).json()).text, '说明')
})

const outgoing = (personal, targets = ['codex']) => ({
  personal,
  direction: 'export',
  targets,
  items: [item('shot', 'library')],
})
const scan = (personal, sources) => ({ personal, direction: 'import', inventory: true, sources })

test('S4 只核对指定工具同名包，区分一致、执行位、缺目录、无此包、失败和共享', (t) => {
  const { home, areas, full, pack, sync, personal } = prepare(t)
  areas.claude = join(home, '.claude/skills')
  areas.cursor = join(home, '.cursor/skills')
  full('library', 'shot')
  const pin = personal()
  const direct = full('codex', 'shot')
  const other = pack('codex', 'else')
  fs.mkdirSync(areas.claude, { recursive: true })
  fs.symlinkSync(direct, join(areas.claude, 'shot'))
  fs.symlinkSync(other, join(areas.claude, 'else'))
  pack('library', 'else')
  sync.scan({ sources: ['codex', 'claude'] })
  const read = fs.readdirSync,
    calls = []
  t.mock.method(fs, 'readdirSync', (dir, ...args) => {
    calls.push(dir)
    return read(dir, ...args)
  })
  const same = sync.scan(scan(pin, ['codex', 'claude', 'cursor']))
  assert.equal(same.items.length, 1)
  assert.deepEqual(same.items[0].aliases, ['claude'])
  assert.equal(same.items[0].status, 'same')
  assert.equal(same.errors[0].root, 'cursor')
  assert.ok(
    same.scannedAt &&
      !calls.some((path) => path.includes('/else') || path.startsWith(areas.agents)),
  )
  const retained = sync.preview({
    direction: 'export',
    targets: ['codex'],
    items: [item('else', 'library')],
  })
  assert.ok(retained.items[0].shared)
  // A scan of a link alone cannot prove that the original is no longer shared.
  assert.equal(sync.scan(scan(pin, ['claude'])).items[0].status, 'blocked')
  const rechecked = sync.preview(outgoing(pin, ['codex']))
  assert.equal(rechecked.items[0].shared, true)
  assert.ok(rechecked.items[0].related.includes('Claude Code'))
  fs.chmodSync(join(direct, 'scripts/run.sh'), 0o644)
  assert.equal(sync.scan(scan(pin, ['codex'])).items[0].status, 'changed')
  fs.mkdirSync(areas.cursor, { recursive: true })
  assert.equal(sync.scan(scan(pin, ['cursor'])).items.length, 0)
  write(join(areas.cursor, 'shot/SKILL.md'), 'broken')
  assert.equal(sync.scan(scan(pin, ['cursor'])).items[0].status, 'blocked')
  assert.throws(() => sync.scan(scan(pin, [])))
  assert.throws(() => sync.scan({ personal: pin, inventory: true }))
  assert.throws(() => sync.scan({ ...scan(pin, ['codex']), personal: { ...pin, revision: 'bad' } }))
})

test('S5 固定个人来源，调整不得跨范围，单改附件使阅读、预览、确认失效', (t) => {
  const { areas, full, sync, personal } = prepare(t)
  const dir = full('library', 'shot')
  full('library', 'other')
  const pin = personal(),
    req = outgoing(pin)
  for (const input of [
    { ...req, origin: { id: 'shot' } },
    { ...req, direction: 'import' },
    { ...req, items: [item('shot', 'collection')] },
    { ...req, items: [...req.items, item('other', 'library')] },
  ])
    assert.throws(() => sync.preview(input))
  const { personal: unused, ...batch } = req
  const original = sync.preview(req)
  assert.throws(() => sync.preview({ ...batch, previous: original.token }), { status: 409 })
  assert.throws(() => sync.preview({ ...req, previous: sync.preview(batch).token }), {
    status: 409,
  })
  const preview = sync.preview(req)
  write(join(dir, 'references/start.md'), 'new')
  assert.throws(() => sync.preview(req), { status: 409 })
  assert.throws(() => sync.scan(scan(pin, ['codex'])), { status: 409 })
  assert.equal(sync.commit({ token: preview.token }).results[0].status, 'conflict')
  assert.equal(fileList(areas.codex), null)
})

test('S5 两个目标逐项授权，撤权、共享变化及单项重试均重新校验', (t) => {
  const { home, areas, full, pack, sync, personal } = prepare(t)
  full('library', 'shot')
  const pin = personal()
  const dir = pack('codex', 'shot', 'old')
  write(join(dir, 'old.txt'), '移除')
  const second = pack('agents', 'shot', 'old')
  const other = fileList(second)
  const req = outgoing(pin, ['codex', 'agents'])
  const start = sync.preview(req)
  assert.deepEqual(
    start.items.map((i) => i.action),
    ['skip', 'skip'],
  )
  assert.ok(start.items[0].changes.some((c) => c.action === 'remove' && c.path === 'old.txt'))
  const updated = sync.preview({
    ...req,
    previous: start.token,
    items: [
      { ...item('shot', 'library', true), targets: ['codex'] },
      { ...item('shot', 'library'), targets: ['agents'] },
    ],
  })
  assert.deepEqual(
    sync.commit({ token: updated.token }).results.map((r) => r.status),
    ['updated', 'skipped'],
  )
  assert.deepEqual(fileList(second), other)
  const dest = join(home, '.claude/skills')
  fs.mkdirSync(dest, { recursive: true })
  fs.symlinkSync(dir, join(dest, 'shot'))
  sync.scan(scan(pin, ['claude', 'codex']))
  const shared = sync.preview(outgoing(pin))
  assert.ok(shared.items[0].shared)
  fs.unlinkSync(join(dest, 'shot'))
  assert.equal(sync.commit({ token: shared.token }).results[0].status, 'conflict')
  const next = sync.preview(outgoing(pin, ['cursor', 'dsh']))
  const permission = sync.toolPreview({
    action: 'disable',
    id: 'cursor',
    revision: sync.tools({}).revision,
  })
  sync.toolCommit({ token: permission.token })
  assert.deepEqual(
    sync.commit({ token: next.token }).results.map((r) => r.status),
    ['failed', 'created'],
  )
  assert.throws(() => sync.preview(outgoing(pin, ['cursor'])))
  assert.ok(!fs.existsSync(join(home, '.cursor/skills/shot')))
})

test('C6 仅个人收录成功项给出新路径和实际版本，跳过与直接分发无分类凭据', (t) => {
  const { db, full, pack, sync } = prepare(t)
  full('codex', 'shot')
  pack('codex', 'old')
  pack('library', 'old', 'previous')
  pack('codex', 'same')
  pack('library', 'same')
  const results = apply(sync, incoming(item('shot'), item('old', 'codex', true), item('same')))
  assert.deepEqual(
    results.map((r) => r.status),
    ['created', 'updated', 'skipped'],
  )
  for (const result of results.slice(0, 2)) {
    assert.equal(result.path, 'skills/' + result.name + '/SKILL.md')
    assert.equal(result.revision, db.list().notes.find((n) => n.path === result.path).revision)
  }
  assert.ok(!results[2].revision)
  const out = apply(sync, {
    direction: 'export',
    target: 'cursor',
    items: [item('shot', 'library')],
  })
  assert.ok(!out[0].revision && !out[0].path)
})
