import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { materialImport } from '../server/material-import.mjs'
import { assetTrash } from '../server/trash.mjs'
import { byteLimit, decodeMarkdown } from '../shared/materials.mjs'
import { fixture, fileList, post, write, incoming, item } from './transfer-fixture.mjs'

const rules = ['project-agents', 'project-claude', 'codex', 'claude']
function setup(t) {
  const f = fixture(t)
  const service = materialImport(f.root, f.db, f.home)
  const files = [
    join(f.root, 'AGENTS.md'),
    join(f.root, 'CLAUDE.md'),
    join(f.home, '.codex/AGENTS.md'),
    join(f.home, '.claude/CLAUDE.md'),
  ]
  function scanItems(sources = rules) {
    const { scan } = service.scan({ sources })
    return sources.map((id, i) => ({
      id,
      name: '副本' + i,
      type: 'rules',
      group: '专项',
      ...service.read({ scan, id }),
    }))
  }
  return { ...f, service, files, scanItems }
}
const manual = (id = 'one', name = '系统概览', body = '背景资料') => ({
  id,
  name,
  type: 'contexts',
  group: '技术',
  body,
})
const commit = (service, items) =>
  service.commit({ token: service.preview({ items }).token, items }).results
const code = (status) => ({ status })

test('来源必须显式勾选，扫描不读取正文，重选使旧扫描与确认失效', (t) => {
  const { root, base, files, service } = setup(t)
  files.forEach((file, i) => write(file, '虚构内容' + i))
  write(join(root, 'nested/AGENTS.md'), '子目录')
  write(join(root, 'rules/AGENTS.md'), '库内配置')
  const before = fileList(base)
  const calls = []
  const original = fs.lstatSync
  const inspect = t.mock.method(fs, 'lstatSync', function (path, ...args) {
    calls.push(path)
    return original.call(this, path, ...args)
  })
  const open = t.mock.method(fs, 'openSync')
  const { scan, candidates } = service.scan({ sources: rules.slice(0, 2) })
  assert.deepEqual(
    candidates.map((x) => [x.id, x.status, x.size]),
    rules.slice(0, 2).map((id) => [id, 'ready', Buffer.byteLength('虚构内容0')]),
  )
  assert.doesNotMatch(JSON.stringify(candidates), /虚构内容|\/Users\/|\/private\/|\/var\//)
  assert.deepEqual([...new Set(calls)], [root, files[0], files[1]])
  assert.equal(open.mock.calls.length, 0)
  inspect.mock.restore()
  open.mock.restore()
  assert.throws(() => service.read({ scan, id: 'codex' }), code(400))
  const second = service.scan({ sources: ['project-agents', 'codex'] })
  assert.equal(second.candidates.length, 2)
  assert.equal(service.read({ scan: second.scan, id: 'codex' }).body, '虚构内容2')
  const items = [
    {
      ...manual(),
      id: 'project-agents',
      type: 'rules',
      group: '全局',
      ...service.read({ scan, id: 'project-agents' }),
    },
  ]
  const { token } = service.preview({ items })
  service.cancel({ token: scan })
  assert.throws(() => service.read({ scan, id: 'project-agents' }), code(409))
  assert.equal(service.commit({ token, items }).results[0].status, 'conflict')
  assert.deepEqual(fileList(base), before)
})
test('来源分别报告缺失、权限、目录、特殊文件、链接及编码错误，不读越界内容', (t) => {
  const { root, base, home, files, service } = setup(t)
  const status = () => service.scan({ sources: rules }).candidates.map((x) => x.status)
  const original = join(base, '外部')
  write(original, '不可泄漏')
  write(files[0], '普通内容')
  write(files[1], '无权限', 0o000)
  assert.deepEqual(status(), ['ready', 'denied', 'missing', 'missing'])
  assert.deepEqual(fs.readdirSync(home), [])
  fs.mkdirSync(join(home, '.claude'))
  fs.symlinkSync(root, join(home, '.codex'))
  fs.linkSync(original, files[3])
  assert.deepEqual(status(), ['ready', 'denied', 'unsupported', 'unsupported'])
  fs.unlinkSync(files[1])
  fs.mkdirSync(files[1])
  fs.unlinkSync(files[3])
  fs.symlinkSync(original, files[3])
  const prior = service.scan({ sources: rules })
  assert.doesNotMatch(JSON.stringify(prior), /不可泄漏|\/Users\/|\/private\/|\/var\//)
  assert.deepEqual(status(), ['ready', 'unsupported', 'unsupported', 'unsupported'])
  fs.unlinkSync(files[0])
  execFileSync('mkfifo', [files[0]])
  assert.equal(status()[0], 'unsupported')
  assert.throws(() => service.read({ scan: prior.scan, id: rules[0] }))
  fs.unlinkSync(files[0])
  for (const [bytes, reason] of [
    [Buffer.from([0xff, 0xf0]), /UTF-8/],
    [Buffer.from([0x00, 0x23]), /二进制/],
    [Buffer.from('  \n'), /为空/],
  ]) {
    write(files[0], bytes)
    assert.throws(() => service.read({ scan: prior.scan, id: rules[0] }), reason)
    assert.throws(() => decodeMarkdown(bytes), reason)
  }
  fs.truncateSync(files[0], byteLimit + 1)
  assert.match(service.scan({ sources: [rules[0]] }).candidates[0].error, /4 MiB/)
  assert.throws(() => service.read({ scan: prior.scan, id: rules[0] }), code(413))
})
test('HTTP 只接受同源固定标识 JSON 请求，保留名、任意路径与超限请求零写入', async (t) => {
  const { listen, base, files } = setup(t)
  write(files[0], '不应出现在错误里')
  const url = await listen()
  const before = fileList(base)
  const send = (action, payload, origin) => post(url, 'material-import/' + action, payload, origin)
  const valid = { sources: ['project-agents'] }
  assert.equal((await send('scan', valid, 'https://example.org')).status, 403)
  assert.equal((await fetch(url + '/api/material-import/scan')).status, 404)
  for (const data of [
    {},
    { sources: [] },
    { sources: ['codex', 'codex'] },
    { sources: ['constructor'] },
    { sources: ['../x'] },
    { sources: [files[0]] },
    { ...valid, path: files[0] },
  ]) {
    const res = await send('scan', data)
    assert.equal(res.status, 400)
    assert.doesNotMatch(await res.text(), /不可泄漏|不应出现在错误里|\/Users\/|\/private\/|\/var\//)
  }
  const res = await send('scan', valid)
  assert.equal(res.headers.get('cache-control'), 'no-store')
  const { scan } = await res.json()
  assert.equal((await send('read', { scan, id: rules[0], path: files[0] })).status, 400)
  assert.equal((await send('read', { scan, id: '../x' })).status, 400)
  const list = [
    { type: 'skills' },
    { group: '../项目' },
    { group: '__proto__' },
    { body: '' },
    { body: 'x\u0000' },
    { body: '\ud800' },
    { source: '伪造' },
    { path: 'rules/另选.md' },
    ...[
      'AGENTS',
      'AGenTS.OVERRIDE',
      'CLAUDE',
      'Claude.Local',
      '../规则',
      '.hidden',
      '标题\n## 注入',
      'X'.repeat(256),
    ].map((name) => ({ name })),
  ]
  for (const change of list) {
    assert.equal((await send('preview', { items: [{ ...manual(), ...change }] })).status, 400)
  }
  assert.equal((await send('preview', { items: [] })).status, 400)
  assert.equal(
    (await send('preview', { items: [manual('one', '过大', 'a'.repeat(byteLimit))] })).status,
    413,
  )
  const bytes = Buffer.concat([
    Buffer.from('{"sources":["'),
    Buffer.from([0xc0]),
    Buffer.from('"]}'),
  ])
  const bad = await fetch(url + '/api/material-import/scan', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: url },
    body: bytes,
  })
  assert.equal(bad.status, 400)
  assert.deepEqual(fileList(base), before)
})
test('导入材料的声明、原文链接、变量、反引号与命令作为文字，最终预览等于独占创建的文件', (t) => {
  const { service, files, scanItems, root, base, home, db } = setup(t)
  const text = [
    '---',
    'description: 不能生效',
    '---',
    '<!-- playbook:v1 {"tags":["示例"]} -->',
    '<!-- playbook-status: 已验证 -->',
    '[收件箱原文](../../inbox/source.md)',
    '![图](draft-image/abc.png)',
    '````text',
    '## 复用文本',
    '  {{变量}} `',
    '````',
    'touch ' + join(base, 'executed'),
    '',
  ].join('\r\n')
  write(files[0], 'PRIVATE_RAW\n' + text)
  write(files[2], '未选择')
  const before = fileList(base)
  const [first] = scanItems([rules[0]])
  const name = '![标题](x) & 山_河'
  const items = [{ ...first, body: text }, manual('manual', name, text)]
  const plan = service.preview({ items })
  assert.ok(plan.token)
  assert.doesNotMatch(JSON.stringify(plan), /PRIVATE_RAW|未选择/)
  assert.deepEqual(fileList(base), before)
  assert.deepEqual(
    service.commit({ token: plan.token, items }).results.map((x) => x.status),
    ['created', 'created'],
  )
  assert.throws(() => service.commit({ token: plan.token, items }), code(409))
  for (const entry of plan.items) {
    assert.equal(fs.readFileSync(join(root, entry.path), 'utf8'), entry.content)
    const note = db.list().notes.find((n) => n.path === entry.path)
    if (entry.id === 'manual') assert.equal(note.info.title, name)
    assert.equal(note.reuse.snippet, text)
    assert.equal(note.info.state, '待验证')
    assert.deepEqual(note.info.tags, [])
    assert.deepEqual(note.info.sources, [])
    assert.equal(note.info.description, undefined)
  }
  assert.equal(fs.readFileSync(files[0], 'utf8'), 'PRIVATE_RAW\n' + text)
  assert.equal(fs.readFileSync(files[2], 'utf8'), '未选择')
  assert.deepEqual(fs.readdirSync(join(root, '.playbook')), ['asset-history'])
  const blobs = join(root, '.playbook/asset-history/files')
  const captured = fs.readdirSync(blobs).map((key) => fs.readFileSync(join(blobs, key), 'utf8'))
  assert.deepEqual(captured.sort(), plan.items.map((row) => row.content).sort())
  assert.ok(!fs.existsSync(join(base, 'executed')))
  assert.deepEqual(fs.readdirSync(home), ['.codex'])
})
test('确认绑定目标、成员、顺序和正文，拒绝篡改、重放、超时、重启和跨操作令牌', (t) => {
  const { service, base, root, home, db, sync, pack } = setup(t)
  const items = [manual(), manual('two', '流程')]
  const trash = assetTrash(root, db)
  pack('codex', 'demo')
  db.save({ path: 'cases/测试.md', content: '原件' })
  const before = fileList(base)
  for (const changes of [
    items.slice(1),
    [...items].reverse(),
    [{ ...items[0], name: '另一个目标' }, items[1]],
    [{ ...items[0], body: '变更正文' }, items[1]],
  ]) {
    const { token } = service.preview({ items })
    assert.throws(() => service.commit({ token, items: changes }), code(409))
    assert.throws(() => service.commit({ token, items }), code(409))
  }
  const { token } = service.preview({ items })
  assert.throws(() => materialImport(root, db, home).commit({ token, items }), code(409))
  const a = sync.preview(incoming(item('demo'))).token
  const b = trash.preview({ action: 'trash', paths: ['cases/测试.md'] }).token
  for (const other of [a, b])
    assert.throws(() => service.commit({ token: other, items }), code(409))
  for (const api of [sync, trash]) assert.throws(() => api.commit({ token }), code(409))
  service.cancel({ token })
  assert.throws(() => service.commit({ token, items }), code(409))
  const expired = service.preview({ items })
  const now = Date.now()
  const timer = t.mock.method(Date, 'now', () => now + 600001)
  assert.throws(() => service.commit({ token: expired.token, items }), code(409))
  timer.mock.restore()
  assert.deepEqual(fileList(base), before)
})
test('来源被改写、换成同内容新文件、删除或改为链接，均不可沿用原预览', (t) => {
  const { service, root, files, scanItems } = setup(t)
  files.forEach((f) => write(f, '虚构来源'))
  const items = scanItems()
  const { token } = service.preview({ items })
  assert.ok(token)
  write(files[0], '已改')
  fs.renameSync(files[1], files[1] + '.bak')
  write(files[1], '虚构来源')
  fs.unlinkSync(files[2])
  fs.unlinkSync(files[3])
  fs.symlinkSync(files[0], files[3])
  const { results } = service.commit({ token, items })
  assert.deepEqual(
    results.map((x) => x.status),
    Array(4).fill('conflict'),
  )
  assert.ok(results.every((x) => x.error.includes('重新读取')))
  assert.ok(!service.preview({ items }).token)
  assert.ok(!fs.existsSync(join(root, 'rules')))
})
test('批内同名与目标链接拦截，预览后抢占和写入中断只影响对应项，成功项不重复', (t) => {
  const { root, service, db, base } = setup(t)
  const before = fileList(base)
  const conflict = service.preview({ items: [manual('one', 'Café'), manual('two', 'CAFE\u0301')] })
  assert.ok(!conflict.token)
  assert.ok(conflict.items.every((x) => x.error.includes('重名')))
  assert.deepEqual(fileList(base), before)
  fs.symlinkSync(base, join(root, 'contexts'))
  assert.ok(!service.preview({ items: [manual()] }).token)
  fs.unlinkSync(join(root, 'contexts'))
  const items = [manual(), manual('two', '冲突'), manual('three', '无法写入')]
  const plan = service.preview({ items })
  assert.ok(plan.token)
  db.save({ path: plan.items[1].path, content: '抢先创建' })
  const link = fs.linkSync
  const inject = t.mock.method(fs, 'linkSync', function (from, to) {
    if (to.endsWith('无法写入.md'))
      throw Object.assign(Error('虚构内部路径/' + base), { code: 'EACCES' })
    return link.call(this, from, to)
  })
  const { results } = service.commit({ token: plan.token, items })
  inject.mock.restore()
  assert.deepEqual(
    results.map((x) => x.status),
    ['created', 'conflict', 'failed'],
  )
  assert.doesNotMatch(results[2].error, /虚构内部路径|\/Users\/|\/private\//)
  const saved = join(root, results[0].path)
  const time = fs.statSync(saved).mtimeMs
  assert.equal(fs.readFileSync(join(root, results[1].path), 'utf8'), '抢先创建')
  assert.equal(fs.readdirSync(join(root, 'contexts/技术')).length, 2)
  assert.equal(db.list().notes.length, 2)
  assert.throws(() => service.commit({ token: plan.token, items }), code(409))
  assert.ok(!service.preview({ items }).token)
  const retry = [{ ...items[1], name: '重命名' }, items[2]]
  assert.deepEqual(
    commit(service, retry).map((x) => x.status),
    ['created', 'created'],
  )
  assert.equal(fs.statSync(saved).mtimeMs, time)
  assert.equal(db.list().notes.length, 4)
})

test('导入同时核对最终 Markdown 和 JSON 大小，超长外层围栏、转义和批量超限均不写入', (t) => {
  const { service, base } = setup(t)
  const before = fileList(base)
  for (const items of [
    [manual('one', '超长围栏', '`'.repeat(1450000))],
    [manual('one', '转义', '\t'.repeat(byteLimit / 2) + 'a')],
    [
      manual('one', '一', 'a'.repeat(byteLimit / 2)),
      manual('two', '二', 'a'.repeat(byteLimit / 2)),
    ],
  ]) {
    assert.throws(() => service.preview({ items }), { status: 413, message: /4 MiB/ })
  }
  const plan = service.preview({ items: [manual('one', '一般正文', 'a'.repeat(byteLimit - 1024))] })
  assert.ok(plan.token)
  assert.ok(Buffer.byteLength(plan.items[0].content) < byteLimit)
  assert.deepEqual(fileList(base), before)
})
test('并发创建大小写等价文件提示冲突，不覆盖已有内容', (t) => {
  const { root, service } = setup(t)
  const items = [manual('one', 'Sample')]
  const { token } = service.preview({ items })
  write(join(root, 'contexts/技术/sample.md'), '原文')
  const { results } = service.commit({ token, items })
  assert.equal(results[0].status, 'conflict')
  assert.equal(fs.readFileSync(join(root, 'contexts/技术/sample.md'), 'utf8'), '原文')
})

test('写后回读发现文件被外部替换时报告待核对路径，不清理对方版本', (t) => {
  const { service, root } = setup(t)
  const items = [manual()]
  const {
    token,
    items: [target],
  } = service.preview({ items })
  const dest = join(root, target.path)
  const unlink = fs.unlinkSync
  const change = t.mock.method(fs, 'unlinkSync', function (path) {
    unlink.call(this, path)
    if (String(path).endsWith('.tmp') && fs.existsSync(dest)) fs.writeFileSync(dest, '外部版本')
  })
  const {
    results: [result],
  } = service.commit({ token, items })
  change.mock.restore()
  assert.equal(result.status, 'failed')
  assert.equal(result.path, target.path)
  assert.match(result.error, /回读/)
  assert.equal(fs.readFileSync(dest, 'utf8'), '外部版本')
  assert.ok(!service.preview({ items }).token)
})

test('4 MiB 边界必须包含现有编辑器的草稿、续存及带引用的正式保存', async (t) => {
  const { service, root, listen } = setup(t)
  const makeItem = (overhead) => ({
    ...manual('5ed4419a-1a3a-446e-a893-4cfad4bd267e', '稿', 'a'.repeat(byteLimit - overhead)),
    group: '项目',
  })
  const tooLarge = makeItem(218)
  assert.ok(
    Buffer.byteLength(JSON.stringify({ token: 'x'.repeat(36), items: [tooLarge] })) < byteLimit,
  )
  assert.throws(() => service.preview({ items: [tooLarge] }), { status: 413 })
  assert.ok(!fs.existsSync(join(root, 'contexts')))
  const [saved] = commit(service, [makeItem(1024)])
  const server = await listen()
  const request = async (route, body) => {
    const res = await post(server, route, body)
    assert.equal(res.status, 200, route)
    return res.json()
  }
  const [entry] = (await (await fetch(server + '/api/library')).json()).notes
  const path = saved.path,
    revision = entry.revision,
    content = entry.content
  const fields = {
    category: 'contexts',
    name: '稿',
    path,
    base: revision,
    text: content,
    folder: '项目',
    slug: '项目',
  }
  const first = await request('drafts', { fields })
  const draft = await request('drafts', { ...first, fields })
  await request('save', { path, content, revision, draft })
  assert.equal(fs.readFileSync(join(root, path), 'utf8'), content)
})
