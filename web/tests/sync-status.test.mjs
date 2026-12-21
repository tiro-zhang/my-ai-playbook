import fs from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  fixture,
  write,
  header,
  post,
  item,
  apply,
  outgoing,
  fileList,
} from './transfer-fixture.mjs'
import { skillSync } from '../server/skill-sync.mjs'
import { setFields } from '../shared/markdown.mjs'

function setup(t) {
  const f = fixture(t)
  const { libraryId } = f.db.list()
  const path = 'skills/demo/SKILL.md'
  const file = join(f.root, '.playbook/skill-sync-status.json')
  const refresh = (sources = ['codex'], single = false) =>
    f.sync.refresh({
      libraryId,
      sources,
      revision: f.sync.tools({}).revision,
      ...(single && { path }),
    })
  const get = (id = 'codex', name = 'demo', sync = f.sync) =>
    sync.status({ libraryId }).items.find((row) => row.name === name && row.toolIds.includes(id))
  const state = async () => {
    await refresh()
    return get().state
  }
  return { ...f, libraryId, path, file, refresh, get, state }
}

test('S1/S2 三方规则逐行验证，反复分歧不建立一致，双方相同更新比较依据', async (t) => {
  const f = setup(t)
  f.pack('library', 'demo', '个性文本不得保存')
  f.pack('codex', 'demo', '乙')
  assert.equal(f.get().state, 'unchecked')
  assert.equal(await f.state(), 'unknown')
  assert.equal(await f.state(), 'unknown')
  for (const [a, b, expected] of [
    ['甲', '甲', 'same'],
    ['乙', '甲', 'local'],
    ['甲', '乙', 'remote'],
    ['乙', '丙', 'conflict'],
    ['乙', '乙', 'same'],
    ['甲', '乙', 'local'],
    ['乙', '丙', 'remote'],
    ['甲', '丙', 'conflict'],
  ]) {
    f.pack('library', 'demo', a)
    f.pack('codex', 'demo', b)
    assert.equal(await f.state(), expected)
  }
  const bytes = fs.readFileSync(f.file, 'utf8')
  assert.ok(!bytes.includes(f.home))
  assert.doesNotMatch(bytes, /个性文本|乙|丙|token|---/)
  const saved = f.get()
  const ds = skillSync(f.root, f.db, f.home)
  assert.deepEqual(f.get('codex', 'demo', ds), saved)
  fs.renameSync(f.areas.codex, f.areas.codex + '.old')
  f.pack('codex', 'demo', '乙')
  assert.equal(await f.state(), 'unknown')
})

test('S2 仅去除有效管理注释，比较脚本、可执行位、空目录和正文中的示例', async (t) => {
  const f = setup(t)
  const left = f.full('library', 'demo')
  const right = f.full('codex', 'demo')
  assert.equal(await f.state(), 'same')
  const file = join(left, 'SKILL.md')
  const raw = fs.readFileSync(file, 'utf8')
  write(file, setFields(raw, { tags: ['制作'] }))
  assert.equal(f.get().state, 'same')
  assert.equal(await f.state(), 'same')
  fs.chmodSync(join(right, 'scripts/run.sh'), 0o644)
  assert.equal(await f.state(), 'remote')
  fs.chmodSync(join(right, 'scripts/run.sh'), 0o755)
  fs.mkdirSync(join(right, 'empty2'))
  assert.equal(await f.state(), 'remote')
  write(file, raw + '\n~~~\n<!-- playbook:v1 {} -->\n~~~\n')
  assert.equal(await f.state(), 'conflict')
  write(file, raw + '\n<!-- playbook:v1 bad -->\n')
  assert.equal(await f.state(), 'blocked')
})

test('S1/S3 不主动扫描工具，局部刷新不改变其他目标，缺包、不可读、共享和中断分别报告', async (t) => {
  const f = setup(t)
  f.pack('library', 'demo')
  f.pack('codex', 'demo')
  f.pack('project', 'extra')
  fs.mkdirSync(f.areas.agents, { recursive: true })
  fs.symlinkSync(join(f.areas.codex, 'demo'), join(f.areas.agents, 'demo'))
  const read = fs.readdirSync
  const visited = []
  const hook = t.mock.method(fs, 'readdirSync', (dir, ...args) => {
    visited.push(dir)
    return read(dir, ...args)
  })
  const before = fileList(f.root)
  f.sync.status({ libraryId: f.libraryId })
  assert.ok(visited.every((p) => !p.startsWith(f.home)))
  assert.deepEqual(fileList(f.root), before)
  await f.refresh(['agents'], true)
  assert.equal(f.get('agents').state, 'blocked')
  assert.ok(!visited.some((p) => p.startsWith(f.areas.codex)))
  await f.refresh(['agents', 'project', 'codex', 'claude'])
  hook.mock.restore()
  assert.equal(f.get().state, 'same')
  assert.deepEqual(new Set(f.get().toolIds), new Set(['agents', 'codex']))
  assert.equal(f.get('project', 'extra').state, 'uncollected')
  assert.equal(f.get('project').state, 'missing')
  assert.equal(f.get('claude').state, 'offline')
  const previous = f.get('project')
  assert.ok(!fs.existsSync(join(f.home, '.claude')))
  const log = join(f.areas.codex, '.playbook-sync-12345678-1234-1234-1234-123456789abc/state.json')
  write(log, JSON.stringify({ name: 'demo' }))
  await f.refresh(['codex'], true)
  assert.equal(f.get().state, 'pending')
  assert.equal(f.get().last.state, 'same')
  assert.deepEqual(f.get('project'), previous)
  assert.ok(fs.existsSync(log))
})

test('S1/S4/S5 预览无副作用，跳过不推进一致，失败保留观察，写入后逐项回读', async (t) => {
  const f = setup(t)
  const src = f.full('library', 'demo')
  f.full('codex', 'demo')
  assert.equal(await f.state(), 'same')
  const prior = f.get()
  write(join(src, 'scripts/data.sh'), 'changed')
  assert.equal(f.get().state, 'stale')
  const old = fileList(f.base)
  const payload = outgoing('codex', item('demo', 'library'))
  const v = f.sync.preview(payload)
  f.sync.cancel({ token: v.token })
  assert.deepEqual(fileList(f.base), old)
  const skipped = apply(f.sync, payload)
  assert.equal(skipped[0].status, 'skipped')
  assert.equal(f.get().last.at, prior.at)
  assert.equal(f.get().write.state, 'skipped')
  assert.equal(await f.state(), 'local')
  const multi = {
    direction: 'export',
    targets: ['codex', 'claude'],
    items: [item('demo', 'library', true)],
  }
  const plan = f.sync.preview(multi)
  write(join(f.areas.codex, 'demo', 'new.txt'), 'later')
  const result = f.sync.commit({ token: plan.token }).results
  assert.equal(result[0].status, 'conflict')
  assert.equal(result[1].status, 'created')
  assert.equal(f.get('claude').state, 'same')
  assert.equal(f.get().last.state, 'local')
  assert.equal(f.get().write.state, 'conflict')
  assert.equal(await f.state(), 'conflict')
  const retry = apply(f.sync, outgoing('codex', item('demo', 'library', true)))
  assert.equal(retry[0].status, 'updated')
  assert.equal(f.get().state, 'same')
  assert.equal(f.get().write.state, 'updated')
})

test('S1/S5 记录损坏不可清空，工具落盘后只提示重查，跨库请求不可用', async (t) => {
  const f = setup(t)
  f.pack('library', 'demo', '最新')
  const base = await f.listen()
  const info = { libraryId: f.libraryId, sources: ['codex'], revision: '' }
  assert.equal((await post(base, 'skill-sync/refresh', { ...info, libraryId: 'fake' })).status, 409)
  await f.refresh()
  write(f.file, 'broken')
  assert.throws(() => f.get(), /损坏/)
  await assert.rejects(f.refresh(), /损坏/)
  const result = apply(f.sync, outgoing('codex', item('demo', 'library')))[0]
  assert.equal(result.status, 'created')
  assert.match(result.warning, /已写入.*未能保存/)
  assert.equal(fs.readFileSync(f.file, 'utf8'), 'broken')
  assert.equal(
    fs.readFileSync(join(f.areas.codex, 'demo/SKILL.md'), 'utf8'),
    header('demo', '最新'),
  )
})

test('S1/S5 较慢的多工具响应不能覆盖较新的单项观察，其他结果保留', async (t) => {
  const f = setup(t)
  f.pack('library', 'demo', '甲')
  f.pack('codex', 'demo', '甲')
  for (let i = 0; i < 12; i++) f.pack('library', 'sample-' + i)
  await f.refresh()
  const slow = f.refresh(['codex', 'project'])
  f.pack('codex', 'demo', '乙')
  await f.refresh(['codex'], true)
  const latest = f.get()
  await slow
  assert.equal(latest.state, 'remote')
  assert.deepEqual(f.get(), latest)
  assert.equal(f.get('project').state, 'offline')
})

test('S3/S4 重启和局部刷新后仍须确认已知共享方，链接变动废弃旧确认', async (t) => {
  const f = setup(t)
  f.pack('library', 'demo', '甲')
  const dest = f.pack('codex', 'demo', '乙')
  const alias = join(f.areas.agents, 'demo')
  fs.mkdirSync(f.areas.agents, { recursive: true })
  fs.symlinkSync(dest, alias)
  await f.refresh(['agents', 'codex'])
  await f.refresh(['codex'])
  const restarted = skillSync(f.root, f.db, f.home)
  assert.deepEqual(f.get('agents', 'demo', restarted).toolIds, ['codex', 'agents'])
  const payload = outgoing('codex', item('demo', 'library', true))
  const preview = restarted.preview(payload)
  assert.equal(preview.items[0].action, 'skip')
  assert.equal(preview.items[0].shared, true)
  assert.ok(preview.items[0].related.includes('通用用户目录'))
  payload.items[0].ack = true
  const ready = restarted.preview({ ...payload, previous: preview.token })
  assert.equal(ready.items[0].action, 'replace')
  fs.unlinkSync(alias)
  f.pack('agents', 'demo', '丙')
  assert.equal(restarted.commit({ token: ready.token }).results[0].status, 'conflict')
  assert.equal(fs.readFileSync(join(dest, 'SKILL.md'), 'utf8'), header('demo', '乙'))
  await restarted.refresh({ libraryId: f.libraryId, sources: ['agents', 'codex'], revision: '' })
  const isolated = restarted.preview(payload)
  assert.equal(isolated.items[0].shared, false)
})

test('S2/S3 同一目录的两个授权顺序互换或单独复检保留基线，写权限独立', async (t) => {
  const f = setup(t)
  f.pack('library', 'demo', '甲')
  const file = join(f.home, 'shared/demo/SKILL.md')
  write(file, header('demo', '甲'))
  const readers = []
  for (const [label, write] of [
    ['只读工具', false],
    ['可写工具', true],
  ]) {
    const config = f.sync.tools({})
    const { token } = f.sync.toolPreview({
      action: 'add',
      revision: config.revision,
      label,
      icon: '◆',
      path: 'shared',
      write,
    })
    readers.push(f.sync.toolCommit({ token }).tools.at(-1).id)
  }
  const [a, b] = readers
  await f.refresh([a, b])
  assert.equal(f.get(a).state, 'same')
  write(file, header('demo', '乙'))
  const result = await f.refresh([b, a])
  assert.equal(result.items.filter((r) => r.toolIds.includes(a)).length, 1)
  assert.equal(f.get(b).state, 'remote')
  await f.refresh([a])
  assert.equal(f.get(a).state, 'remote')
  assert.throws(() => f.sync.preview(outgoing(a, item('demo', 'library', true))), /授权/)
  assert.equal(f.sync.preview(outgoing(b, item('demo', 'library', true))).items[0].action, 'skip')
})

test('S1/S2 分批核对期间文件变化，无效观察不能成为比较依据', async (t) => {
  const f = setup(t)
  const pkg = 'a-demo'
  const dir = f.pack('library', pkg, '甲')
  f.pack('codex', pkg, '甲')
  for (let i = 0; i < 12; i++) f.pack('library', 'later-' + i)
  const first = f.refresh()
  f.pack('codex', pkg, '乙')
  await first
  assert.equal(f.get('codex', pkg).state, 'stale')
  assert.equal(f.get('codex', pkg).last, undefined)
  await f.refresh()
  assert.equal(f.get('codex', pkg).state, 'unknown')
  const second = f.refresh()
  write(join(dir, 'resource'), 'new')
  await second
  assert.equal(f.get('codex', pkg).state, 'stale')
  assert.equal(f.get('codex', pkg).last.state, 'unknown')
  assert.doesNotMatch(fs.readFileSync(f.file, 'utf8'), /unchanged|new|正文/)
})
