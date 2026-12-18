import { setFields, setState } from '../shared/markdown.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fixture, fileList, header, post, write } from './transfer-fixture.mjs'
import { github, url } from './github-fixture.mjs'
import { skillCollection } from '../server/skill-collection.mjs'
import { skillSync } from '../server/skill-sync.mjs'

function setup(t) {
  const gh = github()
  const f = fixture(t, gh.run)
  const collection = skillCollection(f.root, gh.run)
  t.after(collection.close)
  const sync = skillSync(f.root, f.db, f.home, collection)
  const api = collection.actions
  async function plan(...paths) {
    const { items, ticket } = await api.discover({ url })
    return api.preview({
      ticket,
      ids: items.filter((i) => paths.includes(i.path)).map((i) => i.id),
    })
  }
  async function save(...paths) {
    const { token } = await plan(...paths)
    const { results } = await api.commit({ token })
    assert.ok(
      results.every((r) => r.status === 'created'),
      JSON.stringify(results),
    )
    return api.list({})
  }
  const dir = (r) => join(f.root, 'open-source-skills', r.id)
  return { ...f, api, gh, sync, use: sync.use, plan, save, dir }
}
const payload = ({ id, version, name }, targets, overwrite = false) => ({
  direction: targets ? 'export' : 'import',
  origin: { id, version },
  ...(targets ? { targets } : {}),
  items: [{ root: 'collection', name, overwrite }],
})
const apply = (use, data) => use.commit({ token: use.preview(data).token }).results

test('公开链接、固定提交、根目录与错误响应', async (t) => {
  const { api, gh, root, listen } = setup(t)
  const base = await listen()
  assert.equal(
    (await post(base, 'skill-collection/discover', { url }, 'https://example.org')).status,
    403,
  )
  for (const input of [
    'http://github.com/demo/tools',
    'https://github.com.evil/demo/tools',
    'https://user@github.com/demo/tools',
    url + '/tree/main/%2e%2e',
    url + '/tree/main/%2f',
  ])
    await assert.rejects(api.discover({ url: input }))
  assert.equal(gh.requests.length, 0)
  const link = url + '/tree/main/one/demo'
  const response = await post(base, 'skill-collection/discover', { url: link })
  assert.deepEqual(
    (await response.json()).items.map((r) => r.path),
    ['one/demo'],
  )
  gh.ambiguous = true
  await assert.rejects(api.discover({ url: link }), /唯一/)
  gh.ambiguous = false
  gh.truncated = true
  await assert.rejects(api.discover({ url }), /目录树/)
  gh.truncated = false
  gh.offline = true
  await assert.rejects(api.discover({ url }), /公开仓库/)
  gh.offline = false
  gh.tree.length = 0
  gh.add('SKILL.md', header('root'))
  const rootPack = await api.discover({ url })
  assert.equal(rootPack.items[0].name, 'root')
  assert.equal(rootPack.items[0].notices.length, 0)
  const fetches = gh.requests.filter((r) => r.args[0] === 'fetch')
  assert.ok(
    fetches.length > 0 &&
      fetches.every(
        ({ args }) =>
          args.includes('--depth=1') &&
          args.includes('--no-recurse-submodules') &&
          args.at(-2) === 'https://github.com/demo/tools.git',
      ),
  )
  assert.ok(gh.requests.every((r) => !r.args.includes('checkout')))
  assert.ok(!fs.existsSync(join(root, 'open-source-skills')))
})
test('挑选、取消、分支移动、同名并存和重复保护', async (t) => {
  const { api, gh, root, plan, dir } = setup(t)
  const { items, ticket } = await api.discover({ url })
  assert.deepEqual(
    items.map((r) => r.path),
    ['one/demo', 'two/demo', 'other'],
  )
  assert.throws(() => api.preview({ ticket, ids: [] }))
  const old = api.preview({ ticket, ids: [items[0].id] })
  api.cancel({ token: old.token })
  await assert.rejects(api.commit({ token: old.token }))
  assert.ok(!fs.existsSync(join(root, 'open-source-skills')))
  const p = await plan('one/demo', 'two/demo')
  gh.commit = 'b'.repeat(40)
  const results = (await api.commit({ token: p.token })).results
  assert.deepEqual(
    results.map((r) => r.status),
    ['created', 'created'],
  )
  await assert.rejects(api.commit({ token: p.token }))
  const rows = api.list({})
  assert.equal(rows.length, 2)
  assert.ok(rows.every((r) => r.commit === 'a'.repeat(40)))
  const a = rows.find((r) => r.path === 'one/demo')
  assert.equal(fs.readFileSync(join(dir(a), 'licenses/LICENSE'), 'utf8'), 'Example license')
  assert.equal(fs.statSync(join(dir(a), 'package/demo/scripts/run.sh')).mode & 0o111, 0o111)
  const prev = fileList(dir(a))
  assert.equal(
    (await api.commit({ token: (await plan('one/demo')).token })).results[0].status,
    'skipped',
  )
  assert.deepEqual(fileList(dir(a)), prev)
})
test('未选和异常项隔离、失败重试、并发确认', async (t) => {
  const { api, gh, plan, dir } = setup(t)
  gh.add('other/link', 'bad', '120000')
  const { items } = await api.discover({ url })
  assert.match(items[2].error, /链接/)
  const { token } = await plan('one/demo', 'two/demo')
  gh.missing = gh.tree.find((e) => e.path.endsWith('readme.md')).sha
  assert.deepEqual(
    (await api.commit({ token })).results.map((r) => r.status),
    ['created', 'failed'],
  )
  const before = fileList(dir(api.list({})[0]))
  gh.missing = null
  const results = await Promise.all(
    [await plan('two/demo'), await plan('two/demo')].map((p) => api.commit({ token: p.token })),
  )
  assert.deepEqual(results.map((r) => r.results[0].status).sort(), ['created', 'failed'])
  assert.equal(api.list({}).length, 2)
  assert.deepEqual(fileList(dir(api.list({}).find((r) => r.path === 'one/demo'))), before)
})
test('检出后离线读取、备注冲突、二进制、链接和路径隔离', async (t) => {
  const { root, base, save, api } = setup(t)
  const [{ id, version, revision }] = await save('one/demo')
  const data = { id, version, revision, tags: ['记录'], note: '保存' }
  api.notes(data)
  assert.throws(() => api.notes(data), /变化/)
  const dest = join(base, 'checkout')
  fs.mkdirSync(dest)
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: root,
      env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
    })
  git('init', '-q')
  git('add', '--', 'open-source-skills')
  git('checkout-index', '--all', '--prefix=' + dest + '/')
  const restored = skillCollection(dest, () => {
    throw Error('offline')
  }).actions
  assert.equal(restored.list({})[0].note, '保存')
  assert.equal(restored.read({ id, version, path: 'img.bin' }).text, null)
  assert.equal(
    restored.read({ id, version, path: 'LICENSE', license: true }).text,
    'Example license',
  )
  assert.throws(() => restored.read({ id, version, path: '../../source.json' }))
  const file = join(dest, 'open-source-skills', id, 'package/demo/img.bin')
  fs.unlinkSync(file)
  fs.symlinkSync('/dev/null', file)
  assert.ok(restored.list({})[0].error)
  assert.throws(() => restored.read({ id, version }))
})
test('只读收藏直传与个人收录隔离，权限复核和跨渠道确认', async (t) => {
  const { save, dir, use, gh, sync, areas, db, home } = setup(t)
  const [row] = await save('one/demo')
  const src = join(dir(row), 'package/demo')
  const before = fileList(src)
  const count = gh.requests.length
  const send = payload(row, ['codex', 'claude'])
  const { token } = use.preview(send)
  assert.throws(() => sync.commit({ token }))
  assert.throws(() => sync.preview(send))
  assert.deepEqual(
    use.commit({ token }).results.map((r) => r.status),
    ['created', 'created'],
  )
  assert.deepEqual(fileList(join(areas.codex, 'demo')), before)
  assert.deepEqual(fileList(join(home, '.claude/skills/demo')), before)
  assert.ok(!fs.existsSync(areas.library))
  assert.equal(apply(use, payload(row))[0].status, 'created')
  const personal = join(areas.library, 'demo')
  assert.deepEqual(fileList(personal), before)
  db.favorite({ path: 'skills/demo/SKILL.md', active: true })
  write(join(personal, 'mine'), 'extra')
  assert.equal(apply(use, payload(row))[0].status, 'skipped')
  assert.equal(apply(use, payload(row, undefined, true))[0].status, 'updated')
  assert.ok(db.list().favorites.includes('skills/demo/SKILL.md'))
  write(join(personal, 'mine'), 'private')
  assert.deepEqual(fileList(src), before)
  assert.equal(gh.requests.length, count)
  const p = use.preview(payload(row, ['cursor']))
  sync.toolCommit({
    token: sync.toolPreview({ action: 'disable', id: 'cursor', revision: sync.tools({}).revision })
      .token,
  })
  const revoked = use.commit({ token: p.token }).results[0]
  assert.equal(revoked.status, 'failed')
  assert.match(revoked.error, /未授权/)
  assert.ok(!fs.existsSync(join(home, '.cursor/skills')))
  const q = use.preview(payload(row, ['dsh']))
  write(join(src, 'changed'), 'other')
  assert.equal(use.commit({ token: q.token }).results[0].status, 'conflict')
})
test('共享影响、目标独有文件、部分失败、重试和描述要求', async (t) => {
  const { save, areas, use, home } = setup(t)
  const rows = await save('one/demo', 'other')
  const a = rows.find((r) => r.name === 'demo')
  assert.equal(apply(use, payload(a, ['agents']))[0].status, 'skipped')
  const shared = payload(a, ['agents'])
  shared.items[0].ack = true
  assert.equal(apply(use, shared)[0].status, 'created')
  assert.throws(() => use.preview(payload(a, ['project'])))
  assert.equal(
    apply(
      use,
      payload(
        rows.find((r) => r.name === 'other'),
        ['dsh'],
      ),
    )[0].status,
    'blocked',
  )
  const p = use.preview(payload(a, ['codex', 'claude']))
  const extra = join(areas.codex, 'demo/mine')
  write(join(areas.codex, 'demo/SKILL.md'), header('demo'))
  write(extra, 'different')
  assert.deepEqual(
    use.commit({ token: p.token }).results.map((r) => r.status),
    ['conflict', 'created'],
  )
  const retry = use.preview(payload(a, ['codex']))
  assert.ok(retry.items[0].changes.some((c) => c.path === 'mine' && c.action === 'remove'))
  assert.equal(use.commit({ token: retry.token }).results[0].status, 'skipped')
  assert.ok(fs.existsSync(extra))
  assert.equal(apply(use, payload(a, ['codex'], true))[0].status, 'updated')
  assert.ok(!fs.existsSync(extra))
  assert.ok(fs.existsSync(join(home, '.claude/skills/demo/SKILL.md')))
})
test('两种入口使用各自版本，覆盖个人版时保护标签和星标并提示复查', async (t) => {
  const { root, save, dir, use, sync, areas, db } = setup(t)
  const rows = await save('one/demo', 'two/demo')
  const one = rows.find((r) => r.path === 'one/demo'),
    two = rows.find((r) => r.path === 'two/demo')
  apply(use, payload(one))
  const original = fileList(dir(one))
  const n = db.list().notes[0]
  db.save({
    ...n,
    content: setFields(
      setState(n.content + '\n我的版本\n\n## 验证记录\n2026-10-03 通过 12 条对比用例', '已验证'),
      { tags: ['个人'] },
    ),
  })
  db.favorite({ path: n.path, active: true })
  const p = use.preview(payload(two))
  const history = join(root, p.items[0].history)
  const originalText = db.list().notes[0].content
  use.cancel({ token: p.token })
  assert.ok(!fs.existsSync(history))
  assert.match(db.list().notes[0].content, /我的版本/)
  assert.equal(
    apply(sync, {
      direction: 'export',
      target: 'codex',
      items: [{ name: 'demo', root: 'library' }],
    })[0].status,
    'created',
  )
  const personal = join(areas.codex, 'demo/SKILL.md')
  assert.match(fs.readFileSync(personal, 'utf8'), /我的版本/)
  assert.equal(apply(use, payload(two, ['codex'], true))[0].status, 'updated')
  assert.match(fs.readFileSync(personal, 'utf8'), /另一版本/)
  assert.equal(apply(use, payload(two, undefined, true))[0].status, 'updated')
  assert.equal(fs.readFileSync(history, 'utf8'), originalText)
  const after = db.list()
  assert.deepEqual(after.notes[0].info.tags, ['个人'])
  assert.equal(after.notes[0].info.state, '需复查')
  assert.ok(after.favorites.includes(n.path))
  assert.deepEqual(fileList(dir(one)), original)
})
test('第三方验证标记不注入个人库，直接同步保留源码', async (t) => {
  const { save, gh, dir, use, areas } = setup(t)
  gh.add('custom/SKILL.md', setState(header('custom'), '已验证'))
  const [row] = await save('custom')
  assert.throws(() => use.preview(payload(row)), /管理声明/)
  assert.equal(apply(use, payload(row, ['codex']))[0].status, 'created')
  assert.deepEqual(
    fileList(join(areas.codex, 'custom')),
    fileList(join(dir(row), 'package/custom')),
  )
})
test('入口超限、碰撞、损坏清单和外部访问均受阻', async (t) => {
  const { save, dir, gh, api } = setup(t)
  gh.add('other/dup', 'one')
  gh.add('other/DUP', 'two')
  gh.add('huge/SKILL.md', header('huge'))
  gh.tree.at(-1).size = 9 * 1024 * 1024
  const { items } = await api.discover({ url })
  assert.match(items.find((r) => r.path === 'other').error, /冲突/)
  assert.match(items.find((r) => r.path === 'huge').error, /MiB/)
  const [a, b] = await save('one/demo', 'two/demo')
  const file = join(dir(a), 'source.json')
  const metadata = JSON.parse(fs.readFileSync(file))
  metadata.manifest.length = 0
  write(file, JSON.stringify(metadata))
  assert.equal(api.list({}).filter((r) => r.error).length, 1)
  assert.throws(() => api.read({ id: a.id, version: a.version }))
  assert.ok(api.read({ id: b.id, version: b.version }).text)
  assert.throws(() => api.read({ id: '../../oops', version: b.version }))
})
test('发布中断后不展示半包，保留恢复现场', async (t) => {
  const { api, plan, root } = setup(t)
  const p = await plan('one/demo')
  const rename = fs.renameSync
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (from.includes('.pending-')) throw Error('interrupted')
    return rename(from, to)
  })
  const result = (await api.commit({ token: p.token })).results[0]
  assert.match(result.error, /pending-/)
  assert.ok(!fs.existsSync(join(root, 'open-source-skills', p.items[0].id)))
  assert.ok(api.list({}).every((item) => item.error))
})
test('旧入口备份冲突时不覆盖个人版', async (t) => {
  const { save, root, use, areas, pack } = setup(t)
  const [row] = await save('one/demo')
  pack('library', 'demo', '保留个人记录')
  const p = use.preview(payload(row, undefined, true))
  const history = join(root, p.items[0].history)
  write(history, '既有内容')
  const before = fileList(areas.library)
  assert.equal(use.commit({ token: p.token }).results[0].status, 'conflict')
  assert.deepEqual(fileList(areas.library), before)
  assert.equal(fs.readFileSync(history, 'utf8'), '既有内容')
})

test('浅克隆固定提交，确认前可断网，取消与完成均清理各自的临时库', async (t) => {
  const { api, gh } = setup(t)
  const a = await api.discover({ url: url + '.git' })
  const dirA = gh.requests.at(-1).dir
  const b = await api.discover({ url: url + '/tree/' + gh.commit + '/one/demo' })
  const dirB = gh.requests.at(-1).dir
  assert.notEqual(dirA, dirB)
  const p = api.preview({ ticket: a.ticket, ids: [a.items[0].id] })
  api.release({ ticket: a.ticket })
  assert.ok(!fs.existsSync(dirA) && fs.existsSync(dirB))
  await assert.rejects(api.commit({ token: p.token }), /失效/)
  assert.throws(() => api.preview({ ticket: a.ticket, ids: [a.items[0].id] }), /重新解析/)
  gh.offline = true
  const q = api.preview({ ticket: b.ticket, ids: [b.items[0].id] })
  assert.equal((await api.commit({ token: q.token })).results[0].status, 'created')
  assert.ok(!fs.existsSync(dirB))
  assert.equal(gh.requests.filter((r) => r.args[0] === 'fetch').length, 2)
  assert.equal(gh.requests.filter((r) => r.args[0] === 'ls-remote').length, 0)
  await assert.rejects(api.discover({ url }), /公开仓库/)
  assert.ok(!fs.existsSync(gh.requests.at(-1).dir))
})
test('十分钟后释放临时 Git 库，已过期的预览不能再次提交', async (t) => {
  const { api, gh } = setup(t)
  const original = globalThis.setTimeout
  let expire
  t.mock.method(globalThis, 'setTimeout', (job, ms, ...params) => {
    if (ms !== 600000) return original(job, ms, ...params)
    expire = job
    return original(job, ms, ...params)
  })
  const { ticket, items } = await api.discover({ url })
  const dir = gh.requests.at(-1).dir
  const { token } = api.preview({ ticket, ids: [items[0].id] })
  expire()
  assert.ok(!fs.existsSync(dir))
  await assert.rejects(api.commit({ token }), /失效/)
})
test('Git 引用解析只向 fetch 传提交 ID，拒绝版本替换和异常路径', async (t) => {
  const { gh, api } = setup(t)
  for (const bad of [
    '/tree/main/one/%2Fdemo',
    '/tree/main/../demo',
    '/tree/main/%5Cdemo',
    '?foo=1',
  ]) {
    await assert.rejects(api.discover({ url: url + bad }))
  }
  assert.equal(gh.requests.length, 0)
  const old = 'b'.repeat(40)
  await assert.rejects(api.discover({ url: url + '/tree/' + old + '/one/demo' }), /提交不匹配/)
  assert.ok(!fs.existsSync(gh.requests.at(-1).dir))
  const data = await api.discover({ url: url + '/tree/main/one/demo' })
  const fetch = gh.requests.filter((r) => r.args[0] === 'fetch').at(-1)
  assert.equal(fetch.args.at(-1), gh.commit)
  assert.equal(data.items[0].path, 'one/demo')
})
