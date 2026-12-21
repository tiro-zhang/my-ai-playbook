import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { locked } from '../server/operations.mjs'
import { snapshots } from './snapshot-fixture.mjs'
import { write, post, fileList } from './transfer-fixture.mjs'
import { kinds, isComposable } from '../shared/materials.mjs'

async function library(t) {
  const f = snapshots(t)
  const paths = {}
  for (const k of kinds) {
    paths[k] = k === 'skills' ? 'skills/sample/SKILL.md' : k + '/同名.md'
    if (k === 'skills') f.full('library', 'sample')
    else write(join(f.root, paths[k]), '# 同名\n\n正文私密标志\n')
  }
  write(join(f.root, 'inbox/未整理.md'), '收件箱')
  const base = await f.listen()
  const { libraryId, notes } = f.db.list()
  const refs = Object.fromEntries(
    Object.entries(paths).map(([k, path]) => {
      const { generation, copyRevision: version } = notes.find((n) => n.path === path)
      return [k, { path, generation, version }]
    }),
  )
  async function call(route, input = {}, expected = 200) {
    const r = route.endsWith('/list')
      ? await fetch(base + '/api/' + route + '?' + new URLSearchParams({ libraryId, ...input }))
      : await post(base, route, { libraryId, ...input })
    const result = await r.json()
    assert.equal(r.status, expected, route + ' ' + JSON.stringify(result))
    return result
  }
  const pair = [refs.rules, refs.skills]
  const item = {
    name: '复盘',
    scene: '拍摄',
    materials: kinds.filter(isComposable).map((k) => refs[k]),
    companions: kinds.filter((k) => !isComposable(k)).map((k) => refs[k]),
  }
  const local = (name) => join(f.root, '.playbook', name + '.json')
  return { ...f, base, libraryId, refs, call, pair, item, local }
}

test('库内八类资产按用途保存，无向关联可反向解除，互不级联且不存正文', async (t) => {
  const { call, root, pair, refs, item, local } = await library(t)
  const before = kinds.map((k) => fileList(join(root, k)))
  for (const set of ['relationships', 'combinations'])
    assert.deepEqual(await call(set + '/list'), { revision: null, items: [] })
  assert.equal(fs.existsSync(local('relationships')), false)
  assert.equal(fs.existsSync(local('scene-combinations')), false)
  const a = await call('relationships/add', { pair, revision: null })
  assert.deepEqual(a.items, [pair])
  assert.deepEqual(
    await call('relationships/add', { pair: [...pair].reverse(), revision: a.revision }),
    a,
  )
  const b = await call('relationships/add', {
    pair: [refs.rules, refs.prompts],
    revision: a.revision,
  })
  const c = await call('combinations/save', { item, revision: null })
  assert.deepEqual(c.items, [{ ...item, id: c.items[0].id }])
  const d = await call('relationships/remove', { pair: [...pair].reverse(), revision: b.revision })
  assert.equal(d.items.length, 1)
  assert.deepEqual(await call('combinations/list'), c)
  for (const path of [local('relationships'), local('scene-combinations')])
    assert.doesNotMatch(fs.readFileSync(path, 'utf8'), /正文私密标志|whole|preview|content/)
  await call('combinations/remove', { id: c.items[0].id, revision: c.revision })
  assert.deepEqual(await call('relationships/list'), d)
  assert.deepEqual(
    kinds.map((k) => fileList(join(root, k))),
    before,
  )
})

test('只接收本库正式成员，拒绝多余字段、链接、非正文类型和错误来源', async (t) => {
  const { root, call, base, libraryId, pair, refs, item, local } = await library(t)
  assert.equal(
    (
      await fetch(base + '/api/relationships/list?libraryId=' + libraryId, {
        headers: { origin: 'http://example.invalid' },
      })
    ).status,
    403,
  )
  await call('relationships/add', { pair, revision: null, libraryId: 'foreign' }, 409)
  await call('combinations/list', { libraryId: 'other' }, 409)
  for (const invalid of [
    refs.rules,
    { ...refs.skills, content: '隐私' },
    { plugin: 'a'.repeat(64) },
    null,
    ...[
      'inbox/未整理.md',
      'private/a.md',
      '.playbook/trash/x.md',
      '/tmp/abc.md',
      'rules/../a.md',
      'rules/secret.local.md',
      'skills/sample/references/start.md',
      'skills/sample/other.md',
      'rules/AGENTS.md',
    ].map((path) => ({ ...refs.skills, path })),
  ])
    await call('relationships/add', { pair: [refs.rules, invalid], revision: null }, 400)
  fs.symlinkSync(join(root, refs.rules.path), join(root, 'rules/link.md'))
  fs.linkSync(join(root, refs.skills.path), join(root, 'skills/hard.md'))
  for (const path of ['rules/link.md', 'rules/absent.md', refs.skills.path])
    await call(
      'relationships/add',
      { pair: [refs.contexts, { ...refs.skills, path }], revision: null },
      409,
    )
  for (const props of [
    { name: '   ' },
    { id: '-'.repeat(36) },
    { scene: ' ' },
    { materials: [], companions: [] },
    { whole: true },
    { materials: pair },
    { companions: [refs.rules] },
    { materials: [refs.rules, refs.rules] },
    { companions: [refs.skills, refs.skills] },
    { materials: [{ ...refs.rules, preview: '泄漏' }] },
    { materials: [null] },
    { companions: [{ plugin: '../', name: 'fake', version: '2' }] },
  ])
    await call('combinations/save', { item: { ...item, ...props }, revision: null }, 400)
  assert.equal(fs.existsSync(local('relationships')), false)
  assert.equal(fs.existsSync(local('scene-combinations')), false)
})

test('名称按场景去重，按 ID 编辑和删除，旧修订不能覆盖或复活', async (t) => {
  const { call, item, refs } = await library(t)
  const initial = { ...item, name: 'Task' }
  const a = await call('combinations/save', { item: initial, revision: null })
  await call('combinations/save', { item: { ...item, name: 'task' }, revision: a.revision }, 400)
  const b = await call('combinations/save', {
    item: { ...initial, scene: '另一场景', materials: [] },
    revision: a.revision,
  })
  const edited = { ...a.items[0], name: '调整', materials: [refs.rules], companions: [] }
  await call('combinations/save', { item: edited, revision: a.revision }, 409)
  const c = await call('combinations/save', { item: edited, revision: b.revision })
  assert.deepEqual(c.items, [edited, b.items[1]])
  await call('combinations/remove', { id: edited.id, revision: b.revision }, 409)
  const d = await call('combinations/remove', { id: edited.id, revision: c.revision })
  for (const revision of [c.revision, d.revision])
    await call('combinations/save', { item: edited, revision }, 409)
  assert.deepEqual(d.items, [b.items[1]])
  assert.deepEqual(await call('combinations/list'), d)
})

test('同字节替换、回收恢复与移走需要核对，旧失效引用可原样保留或清理', async (t) => {
  const { root, db, call, item, pair, refs } = await library(t)
  const a = await call('combinations/save', { item, revision: null })
  const b = await call('relationships/add', { pair, revision: null })
  const path = join(root, refs.rules.path)
  write(path + '.new', fs.readFileSync(path))
  fs.renameSync(path + '.new', path)
  await call('relationships/add', { pair, revision: b.revision }, 409)
  await call('combinations/save', { item: { ...item, name: 'new' }, revision: a.revision }, 409)
  const current = db.list().notes.find((n) => n.path === refs.rules.path)
  assert.notEqual(current.copyRevision, refs.rules.version)
  db.membership(refs.rules.path)
  const restored = db.list().notes.find((n) => n.path === refs.rules.path)
  assert.notEqual(restored.generation, current.generation)
  const updated = {
    ...a.items[0],
    materials: [
      { path: restored.path, version: restored.copyRevision, generation: restored.generation },
    ],
  }
  const c = await call('combinations/save', { item: updated, revision: a.revision })
  fs.unlinkSync(path)
  const d = await call('combinations/save', {
    item: { ...updated, name: '换名' },
    revision: c.revision,
  })
  assert.deepEqual(d.items[0].materials, updated.materials)
  await call('combinations/save', { item: a.items[0], revision: d.revision }, 409)
  await call('relationships/remove', { pair, revision: b.revision })
  await call('combinations/remove', { id: updated.id, revision: d.revision })
})

test('仅解析选定快照，备注不换版，损坏项不影响其他成员或列表', async (t) => {
  const { plugin, save, api, call, location, item } = await library(t)
  plugin('budget', '1')
  plugin('budget', '2')
  plugin('budget', '1', {}, 'second')
  const items = await save()
  assert.equal(items.length, 3)
  const companions = items.map(({ id, name, version }) => ({ plugin: id, name, version }))
  const a = await call('combinations/save', { revision: null, item: { ...item, companions } })
  const [one, two] = items
  api.notes({ id: one.id, tags: [], note: '本机备注', category: '', revision: one.revision })
  const ids = items.map((row) => row.id)
  const ok = await call('combinations/resolve', { ids })
  assert.equal(ok.length, 3)
  assert.ok(ok.every((x) => x.name === 'budget' && !x.error))
  assert.ok(!JSON.stringify(ok).includes('本机备注'))
  write(join(location(one), 'plugin.json'), 'changed')
  const problem = await call('combinations/resolve', { ids: [one.id, two.id] })
  assert.match(problem[0].error, /校验/)
  assert.deepEqual(problem[1], ok[1])
  assert.deepEqual(await call('combinations/list'), a)
  await call(
    'combinations/save',
    { item: { ...item, name: 'new', companions }, revision: a.revision },
    409,
  )
  await call(
    'combinations/save',
    {
      item: { ...item, name: 'new', companions: [{ ...companions[1], version: 'fake' }] },
      revision: a.revision,
    },
    409,
  )
  const b = await call('combinations/save', {
    item: { ...a.items[0], companions: companions.slice(1) },
    revision: a.revision,
  })
  assert.deepEqual(b.items[0].companions, companions.slice(1))
})

test('损坏、未知格式及链接只阻止对应记录写入，其他记录不受影响', async (t) => {
  const { root, local, call, pair, item } = await library(t)
  const file = local('relationships')
  for (const invalid of [
    'bad',
    '{"format":2,"items":[]}',
    '{"format":1,"items":[[]]}',
    '{"format":1,"items":[],"extra":true}',
  ]) {
    write(file, invalid)
    await call('relationships/list', {}, 409)
    await call('relationships/add', { pair, revision: null }, 409)
    assert.equal(fs.readFileSync(file, 'utf8'), invalid)
  }
  fs.unlinkSync(file)
  const target = join(root, 'target.json')
  write(target, '{"format":1,"items":[]}')
  fs.symlinkSync(target, file)
  await call('relationships/list', {}, 409)
  await call('relationships/add', { pair, revision: null }, 409)
  assert.ok(fs.lstatSync(file).isSymbolicLink())
  assert.equal(fs.readFileSync(target, 'utf8'), '{"format":1,"items":[]}')
  fs.unlinkSync(file)
  await call('combinations/save', { item, revision: null })
  write(local('scene-combinations'), 'broken')
  await call('combinations/list', {}, 409)
  await call('combinations/save', { item, revision: null }, 409)
  assert.equal(fs.readFileSync(local('scene-combinations'), 'utf8'), 'broken')
  const saved = await call('relationships/add', { pair, revision: null })
  assert.equal(saved.items.length, 1)
})

test('两个进程共用写锁，同一修订的并行建联只有一个写入成功', async (t) => {
  const { root, libraryId, pair, base, refs, call } = await library(t)
  const input = { libraryId, revision: null, pair }
  const child = locked(root, () =>
    spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        [
          "import {taskLibrary} from './web/server/task-library.mjs'",
          "import {library} from './web/server/library.mjs'",
          'const root=process.argv[1]',
          "try { taskLibrary(root,library(root),{})['relationships/add'](JSON.parse(process.argv[2])); process.exitCode=1 }",
          "catch (e) { if(e.status!==409||!e.message.includes('其他操作')) throw e }",
        ].join('\n'),
        root,
        JSON.stringify(input),
      ],
      { encoding: 'utf8', cwd: new URL('../../', import.meta.url) },
    ),
  )
  assert.equal(child.status, 0, child.stderr)
  const results = await Promise.all([
    post(base, 'relationships/add', input),
    post(base, 'relationships/add', { ...input, pair: [refs.contexts, refs.cases] }),
  ])
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409])
  assert.equal((await call('relationships/list')).items.length, 1)
})
