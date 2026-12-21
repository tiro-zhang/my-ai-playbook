import fs from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { assetTrash } from '../server/trash.mjs'
import { write, post, apply, fileList, header } from './transfer-fixture.mjs'
import { snapshots } from './snapshot-fixture.mjs'
import { setFields, setState } from '../shared/markdown.mjs'

async function setup(t) {
  const f = snapshots(t)
  const base = await f.listen()
  const { libraryId } = f.db.list()
  const call = async (route, args = {}, code = 200) => {
    const response = await post(base, route, { libraryId, ...args })
    const result = await response.json()
    assert.equal(response.status, code, JSON.stringify(result))
    return result
  }
  const scan = (group) => call('health/check', { group })
  const ref = (path) => {
    const { generation, copyRevision: version } = f.db.list().notes.find((n) => n.path === path)
    return { path, generation, version }
  }
  const file = (path) => join(f.root, path)
  return { ...f, base, libraryId, call, scan, ref, file }
}
const rule = 'rules/预算.md'
const skill = 'skills/demo/SKILL.md'

test('H1/H2 空库、真实引用和异常目录，检查仅读个人库，失败范围不归零', async (t) => {
  const f = await setup(t)
  assert.equal((await f.scan('files')).checked, 0)
  await f.call('health/check', { group: 'files', libraryId: 'wrong' }, 409)
  await f.call('health/check', { group: 'fake' }, 400)
  write(
    f.file(rule),
    '# 预算\n\n[有效](../assets/good.png)\n\n[找不到](other.md)\n\n![图][a]\n\n[a]: ../assets/not.png\n[unused]: ignored.md\n\n~~~\n[示例](fake.md)\n~~~\n\n[远端](https://example.com/a)\n[越界](../../../private/token)\n',
  )
  write(f.file('assets/good.png'), 'image')
  write(f.file('tools/异常.md'), '<!-- playbook:v1 bad -->\n# 密钥不应出现在报告')
  write(f.file('skills/empty/res.txt'), 'resource')
  write(f.file(skill), header('wrong-name'))
  fs.symlinkSync(f.home, f.file('skills/demo/broken'))
  write(f.file('skills/demo/examples/sample.md'), '[示例](example.md)')
  write(f.file('inbox/忽略.md'), '[示例](fake.md)')
  const before = fileList(f.root)
  const report = await f.scan('files')
  assert.equal(report.checked, 4)
  assert.equal(report.issues.length, 7, JSON.stringify(report))
  assert.deepEqual(
    report.issues
      .filter((x) => x.target)
      .map((x) => x.target)
      .sort(),
    ['assets/not.png', 'rules/other.md'],
  )
  assert.match(JSON.stringify(report), /入口缺失/)
  assert.match(JSON.stringify(report), /分类声明/)
  assert.match(JSON.stringify(report), /包成员不可用/)
  assert.doesNotMatch(
    JSON.stringify(report),
    /私密|token|fake\.md|ignored\.md|example\.md|密钥|https:|good\.png/,
  )
  assert.deepEqual(fileList(f.root), before)
  const read = fs.readdirSync
  const mock = t.mock.method(fs, 'readdirSync', (p, ...args) => {
    if (p === f.file('tools')) throw Object.assign(Error('拒绝'), { code: 'EACCES' })
    return read(p, ...args)
  })
  const partial = await f.scan('files')
  mock.mock.restore()
  assert.ok(partial.failures.some((x) => x.includes('tools')))
  assert.ok(partial.issues.some((x) => x.path === rule))
})

test('H3 一条关联和两套组合分别报告，缺失插件不回退到同名版本', async (t) => {
  const f = await setup(t)
  f.plugin('check', '1')
  f.plugin('check', '2')
  const [pin] = await f.save()
  write(f.file(rule), '规则正文')
  f.pack('library', 'demo')
  const pair = [f.ref(rule), f.ref(skill)]
  await f.call('relationships/add', { pair, revision: null })
  let revision = null
  for (const name of ['预算', '混合素材']) {
    const companions = [pair[1]]
    if (name === '预算') companions.push({ plugin: pin.id, version: pin.version, name: pin.name })
    const item = { scene: '制作', name, materials: [pair[0]], companions }
    revision = (await f.call('combinations/save', { item, revision })).revision
  }
  assert.equal((await f.scan('relationships')).issues.length, 0)
  assert.equal((await f.scan('combinations')).issues.length, 0)
  write(f.file(rule), '变化')
  write(join(f.location(pin), 'plugin.json'), '坏包')
  const current = fileList(f.root)
  const relationships = await f.scan('relationships')
  assert.equal(relationships.issues.length, 1)
  assert.equal(relationships.issues[0].path, rule)
  const combos = await f.scan('combinations')
  assert.equal(combos.issues.length, 3)
  assert.equal(combos.issues.filter((x) => x.path === rule).length, 2)
  assert.match(combos.issues.find((x) => x.plugin).reason, /配套资料 2/)
  assert.deepEqual(fileList(f.root), current)
  write(f.file('.playbook/relationships.json'), 'broken')
  const partial = await f.scan('relationships')
  assert.equal(partial.failures.length, 1)
  assert.equal((await f.scan('combinations')).issues.length, 3)
})

test('H4/H5 声明与实测依据分开，分类不失效，恢复、脚本变化、新确认和旧验证各有证据', async (t) => {
  const f = await setup(t)
  const input = setState('# 预算\n\n实测样例已记录', '已验证')
  const confirm = { libraryId: f.libraryId }
  f.db.save({ path: rule, content: input, verification: confirm })
  const first = f.db.history.open(rule).data.versions[0].id
  const save = async (content, again = false) => {
    const current = f.db.list().notes.find((n) => n.path === rule)
    const stamp = f.db.history.open(rule).stamp
    f.db.save({
      path: rule,
      revision: current.revision,
      content,
      ...(again && { verification: { ...confirm, stamp } }),
    })
  }
  assert.equal((await f.scan('verification')).counts.verified, 1)
  await save(setFields(input, { tags: ['分类变更'] }))
  assert.equal((await f.scan('verification')).issues.length, 0)
  await save(input.replace('样例', '新版'))
  const issue = (await f.scan('verification')).issues[0]
  assert.equal(issue.basis, first)
  assert.equal(issue.path, rule)
  assert.doesNotMatch(JSON.stringify(issue), /样例|实测/)
  const { token } = await f.call('history/preview', { path: rule, stamp: issue.stamp, to: first })
  await f.call('history/commit', { token })
  assert.equal((await f.scan('verification')).counts.review, 1)
  const versions = f.db.history.open(rule).data.versions.length
  await save(input, true)
  assert.equal(f.db.history.open(rule).data.versions.length, versions)
  assert.equal((await f.scan('verification')).counts.verified, 1)
  write(f.file('contexts/旧.md'), input)
  write(f.file('prompts/未测.md'), '未测')
  f.db.save({ path: skill, content: setState(header('demo'), '已验证'), verification: confirm })
  const stale = f.db.history.open(skill).stamp
  write(f.file('skills/demo/scripts/run.sh'), '脚本')
  const current = f.db.list().notes.find((n) => n.path === skill)
  assert.throws(() => f.db.save({ ...current, verification: { ...confirm, stamp: stale } }), /变化/)
  const report = await f.scan('verification')
  assert.deepEqual(report.counts, { verified: 1, review: 1, never: 1, unknown: 1 })
  assert.ok(report.issues.find((i) => i.path === skill))
})

test('H1/H4 跨工具观察保留时间，共享冲突只报告一次，复检不读取外部目录', async (t) => {
  const f = await setup(t)
  f.pack('library', 'demo')
  f.pack('codex', 'demo')
  fs.mkdirSync(f.areas.agents, { recursive: true })
  fs.symlinkSync(join(f.areas.codex, 'demo'), join(f.areas.agents, 'demo'))
  const params = { sources: ['codex', 'agents'], revision: '' }
  await f.call('skill-sync/refresh', params)
  f.pack('library', 'demo', '库')
  f.pack('codex', 'demo', '工具')
  const sync = await f.call('skill-sync/refresh', params)
  const row = sync.items.find((i) => i.state === 'conflict')
  const before = fileList(f.root)
  const read = fs.readdirSync
  const visited = []
  const hook = t.mock.method(fs, 'readdirSync', (dir, ...args) => {
    visited.push(dir)
    return read(dir, ...args)
  })
  const report = await f.scan('sync')
  hook.mock.restore()
  assert.ok(visited.every((p) => !p.startsWith(f.home)))
  assert.deepEqual(fileList(f.root), before)
  assert.equal(report.issues.length, 1)
  assert.equal(report.issues[0].at, row.at)
  assert.ok(report.counts.unchecked > 0)
  assert.deepEqual(report.unchecked, ['claude', 'dsh', 'cursor', 'project'])
  f.pack('library', 'demo', '库变化')
  const changed = await f.scan('sync')
  assert.equal(changed.issues[0].state, 'stale')
  assert.match(changed.issues[0].reason, /双方冲突/)
})

test('H2 原件缺失与主动回收不同，无效历史不阻断其他范围', async (t) => {
  const f = await setup(t)
  f.db.save({ path: rule, content: '一' })
  f.db.save({ path: 'cases/材料.md', content: '二' })
  apply(assetTrash(f.root, f.db), { action: 'trash', paths: ['cases/材料.md'] })
  fs.unlinkSync(f.file(rule))
  const report = await f.scan('files')
  assert.equal(report.issues.length, 1)
  assert.equal(report.issues[0].path, rule)
})

test('贯通 · 积分分析分发后分别改脚本，恢复并复检，组合需核对且两个独立工具原样保留', async (t) => {
  const f = await setup(t)
  const dir = f.full('library', 'demo')
  const codex = join(f.areas.codex, 'demo')
  const claude = join(f.home, '.claude/skills/demo')
  const original = fileList(dir)
  const path = skill
  const list = () => f.call('history/list', { path })
  const stamp = (await list()).stamp
  const stable = await f.call('history/name', {
    path,
    stamp,
    name: '积分分析稳定版',
    version: 'current',
  })
  write(f.file(rule), '# 预算说明')
  const item = {
    scene: '制作',
    name: '制作前预算',
    materials: [f.ref(rule)],
    companions: [f.ref(path)],
  }
  await f.call('combinations/save', { item, revision: null })
  await f.call('relationships/add', { revision: null, pair: [f.ref(path), f.ref(rule)] })
  const initial = apply(f.sync, {
    direction: 'export',
    targets: ['codex', 'claude'],
    items: [{ name: 'demo', root: 'library' }],
  })
  assert.ok(initial.every((r) => r.status === 'created' && r.checked))
  const sources = ['codex', 'claude']
  const refresh = () => f.call('skill-sync/refresh', { sources, revision: '' })
  const script = 'scripts/run.sh'
  write(join(dir, script), '本地加入新报价')
  write(join(claude, script), '独立调整秒数')
  const prior = await refresh()
  assert.deepEqual(
    prior.items.filter((x) => sources.includes(x.tool)).map((x) => x.state),
    ['local', 'conflict'],
  )
  const snapshot = [fileList(codex), fileList(claude)]
  const plan = await f.call('history/preview', {
    path,
    to: stable.versions[0].id,
    stamp: (await list()).stamp,
  })
  assert.deepEqual(plan.impact.relationships, [rule])
  assert.equal(plan.impact.tools.length, 2)
  assert.deepEqual(plan.impact.unchecked, ['agents', 'dsh', 'cursor', 'project'])
  assert.equal(plan.impact.combinations[0].name, '制作前预算')
  await f.call('history/commit', { token: plan.token })
  assert.deepEqual(fileList(dir), original)
  assert.equal((await f.scan('relationships')).issues.length, 1)
  assert.equal((await f.scan('combinations')).issues[0].name, '制作前预算')
  assert.deepEqual(
    (await f.scan('sync')).issues.map((i) => i.state),
    ['stale', 'stale'],
  )
  const results = (await refresh()).items
  assert.equal(results.find((r) => r.tool === 'codex').state, 'same')
  assert.equal(results.find((r) => r.tool === 'claude').state, 'remote')
  assert.deepEqual([fileList(codex), fileList(claude)], snapshot)
  assert.equal((await list()).versions.length, 3)
})

test('V2/S5 收藏直发不认作个人包，转入个人库及插件提取留版并保留第三方原件', async (t) => {
  const f = await setup(t)
  const plugin = f.plugin('demo-shelf')
  write(join(plugin, 'skills/demo/SKILL.md'), header('demo', '插件入口'))
  write(join(plugin, 'skills/demo/.data'), '插件资源')
  const [p] = await f.save()
  const [row] = await f.collect('one/demo')
  const originals = () => [fileList(f.location(p)), fileList(f.file('open-source-skills'))]
  const before = originals()
  const transfer = async (channel, params) => {
    const call = async (key, input) => {
      const r = await post(f.base, channel + '/' + key, input)
      const body = await r.json()
      assert.equal(r.status, 200, JSON.stringify(body))
      return body
    }
    const plan = await call('preview', params)
    return (await call('commit', { token: plan.token })).results[0]
  }
  const info = { name: 'demo', root: 'collection', overwrite: true }
  const from = { origin: { id: row.id, version: row.version }, items: [info] }
  f.pack('library', 'demo', '个人内容')
  f.pack('codex', 'demo', '个人内容')
  const inspect = () => f.call('skill-sync/refresh', { revision: '', sources: ['codex'] })
  const history = async () => (await f.call('history/list', { path: skill })).versions
  assert.equal((await inspect()).items[0].state, 'same')
  const sent = await transfer('skill-collection/use', {
    ...from,
    direction: 'export',
    targets: ['codex'],
  })
  assert.equal(sent.status, 'updated')
  assert.equal(sent.checked, undefined)
  assert.deepEqual(await history(), [])
  const saved = (await f.call('skill-sync/status')).items[0]
  assert.equal(saved.state, 'stale')
  assert.equal(saved.write.state, 'other')
  assert.equal((await inspect()).items[0].state, 'remote')
  assert.equal(
    (await transfer('skill-collection/use', { ...from, direction: 'import' })).status,
    'updated',
  )
  assert.equal((await history()).at(-1).source, '开源收藏')
  assert.equal(
    (
      await transfer('plugins/extract', {
        direction: 'import',
        origin: { id: p.id, version: p.digest },
        items: [info],
      })
    ).status,
    'updated',
  )
  assert.deepEqual(
    (await history()).map((v) => v.source),
    ['修改前原件', '开源收藏', '插件提取'],
  )
  assert.equal(fs.readFileSync(f.file('skills/demo/.data'), 'utf8'), '插件资源')
  assert.deepEqual(originals(), before)
})

test('H2 图片必须是可读普通文件，目录链接可用，不读出目标内容', async (t) => {
  const f = await setup(t)
  const unusable = f.file('assets/不可读.png')
  const okay = f.file('assets/参考图.png')
  write(unusable, '私有示例')
  write(okay, '示例数据')
  fs.mkdirSync(f.file('assets/文件夹'))
  write(
    f.file('sop/例.md'),
    [
      '![图](../assets/不可读.png)',
      '![目录](../assets/文件夹)',
      '![可读](../assets/参考图.png)',
      '[资料](../assets/文件夹)',
    ].join('\n\n'),
  )
  const access = fs.accessSync,
    read = fs.readFileSync
  const denied = t.mock.method(fs, 'accessSync', (path, mode) => {
    if (path === unusable) throw Object.assign(new Error('denied'), { code: 'EACCES' })
    return access(path, mode)
  })
  const visited = []
  const watcher = t.mock.method(fs, 'readFileSync', (path, ...args) => {
    visited.push(path)
    return read(path, ...args)
  })
  const result = await f.scan('files')
  denied.mock.restore()
  watcher.mock.restore()
  assert.deepEqual(
    result.issues.map((i) => i.target),
    ['assets/不可读.png', 'assets/文件夹'],
  )
  assert.match(result.issues[0].reason, /不可读/)
  assert.match(result.issues[1].reason, /普通文件/)
  assert.equal(result.failures.length, 1)
  assert.ok(!visited.includes(okay) && !visited.includes(unusable))
  assert.doesNotMatch(JSON.stringify(result), /私有示例|示例数据/)
})
