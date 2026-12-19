import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import {
  fixture,
  write,
  header,
  fileList,
  post,
  apply,
  outgoing,
  item,
} from './transfer-fixture.mjs'
import { github, url } from './github-fixture.mjs'
import { pluginLibrary } from '../server/plugin-library.mjs'
import { skillSync } from '../server/skill-sync.mjs'

const manifest = (name = 'example', extra = {}) =>
  JSON.stringify({ name, version: '1.0.0', description: 'Offline sample', ...extra })
function setup(t, pluginRunner) {
  const gh = github(),
    f = fixture(t, gh.run)
  const lib = pluginLibrary(f.root, { home: f.home, gitRunner: gh.run, pluginRunner })
  t.after(() => lib.close())
  const { extract } = skillSync(f.root, f.db, f.home, undefined, lib)
  const api = lib.actions
  const preview = ({ items, ticket }) => api.preview({ ticket, ids: items.map((i) => i.id) })
  const dir = join(f.home, 'local', 'sample')
  const save = async () => {
    const scan = await api.scan({ custom: 'local' })
    assert.deepEqual(scan.errors, [])
    const { token } = preview(scan)
    assert.ok(api.commit({ token }).results.every((r) => r.status === 'created'))
    return api.list({}).items[0]
  }
  const pack = (row) => join(f.root, '.playbook', 'plugins', row.id, 'package')
  return { ...f, api, preview, extract, install: lib.install, gh, dir, pack, save }
}
test('按范围检查三种缓存和自定义包，拒绝路径、链接、敏感数据，不改变普通扫描', async (t) => {
  const { home, root, dir, api, sync, listen } = setup(t)
  const codex = join(home, '.codex/plugins/cache/source/example/1')
  write(join(codex, '.codex-plugin/plugin.json'), manifest('example', { mcpServers: {} }))
  write(
    join(home, '.claude/plugins/cache/source/alpha/1/.claude-plugin/plugin.json'),
    manifest('alpha'),
  )
  write(join(home, '.cursor/plugins/local/beta/.cursor-plugin/plugin.json'), manifest('beta'))
  write(join(dir, 'plugin.json'), manifest('example'))
  write(join(dir, 'examples/more/plugin.json'), manifest('nested'))
  const before = fileList(home)
  const data = await api.scan({ tools: ['codex', 'cursor', 'claude'], custom: '~/local' })
  assert.deepEqual(
    data.items.map((x) => x.source),
    ['codex', 'cursor', 'claude', '自定义 · local'],
  )
  assert.deepEqual(data.items[0].capabilities, ['MCP'])
  assert.equal(data.items[0].skills.length, 0)
  assert.equal((await api.scan({ tools: ['cursor'] })).items.length, 1)
  assert.ok(!sync.scan({ direction: 'import' }).items.some((x) => x.name === 'example'))
  assert.deepEqual(fileList(home), before)
  assert.equal(fs.existsSync(join(root, '.playbook/plugins')), false)
  fs.symlinkSync(dir, join(home, 'alias'))
  for (const custom of ['../book', '/', '~/.ssh', '~/', 'alias', 'local/../local', root])
    assert.equal((await api.scan({ custom })).items.length, 0)
  const file = join(dir, 'x')
  fs.symlinkSync(join(codex, '.codex-plugin/plugin.json'), file)
  assert.equal((await api.scan({ custom: 'local' })).items.length, 0)
  fs.unlinkSync(file)
  write(join(dir, '.mcp.json'), JSON.stringify({ env: { API_KEY: 'example-sensitive-value' } }))
  write(join(home, 'local/broken/plugin.json'), '{')
  const bad = await api.scan({ custom: 'local', tools: ['claude'] })
  assert.equal(bad.items.length, 1)
  assert.match(bad.errors.join(' '), /凭据/)
  assert.ok(!JSON.stringify(bad).includes('example-sensitive-value'))
  const base = await listen()
  assert.equal((await post(base, 'plugins/list', {}, 'https://invalid.example')).status, 403)
  assert.equal((await post(base, 'plugins/scan', { path: dir })).status, 400)
  assert.equal((await post(base, 'plugins/read', { id: '../../' })).status, 400)
})

test('新旧版本并存，附件与权限完整，变更、重放、取消与过期不会写入', async (t) => {
  const { dir, api, pack, preview, root } = setup(t)
  write(join(dir, 'plugin.json'), manifest())
  write(join(dir, 'ref.md'), 'before')
  write(join(dir, 'x.sh'), 'exit 42', 0o755)
  write(join(dir, 'SKILL.md'), 'root data')
  const s = await api.scan({ custom: 'local' })
  const one = preview(s)
  api.cancel({ token: one.token })
  assert.throws(() => api.commit({ token: one.token }))
  assert.throws(() => api.preview({ ticket: s.ticket, ids: ['x'] }))
  const expired = preview(s)
  const now = Date.now()
  const clock = t.mock.method(Date, 'now', () => now + 601000)
  assert.throws(() => api.commit({ token: expired.token }))
  clock.mock.restore()
  assert.equal(fs.existsSync(join(root, '.playbook/plugins')), false)
  const first = preview(s)
  assert.equal(api.commit({ token: first.token }).results[0].status, 'created')
  assert.throws(() => api.commit({ token: first.token }))
  assert.equal(api.commit({ token: preview(s).token }).results[0].status, 'skipped')
  const row = api.list({}).items[0]
  const old = fileList(dir)
  assert.deepEqual(fileList(pack(row)), old)
  const stale = preview(s)
  write(join(dir, 'ref.md'), 'changed')
  assert.equal(api.commit({ token: stale.token }).results[0].status, 'conflict')
  write(join(dir, 'plugin.json'), manifest('example', { version: '2.0.0' }))
  fs.unlinkSync(join(dir, 'x.sh'))
  const p = preview(await api.scan({ custom: 'local' }))
  assert.deepEqual(
    p.items[0].diff.map((x) => x.action),
    ['change', 'change', 'remove'],
  )
  assert.equal(api.commit({ token: p.token }).results[0].status, 'created')
  assert.equal(api.list({}).items.length, 2)
  assert.deepEqual(fileList(pack(row)), old)
})

test('GitHub 仓库与指定目录固定提交，离线读取、备注版本与损坏隔离', async (t) => {
  const { gh, api, preview, pack } = setup(t)
  gh.add('one/.claude-plugin/plugin.json', manifest())
  gh.add('two/.codex-plugin/plugin.json', manifest())
  gh.add('third/plugin.json', manifest('bad'))
  gh.add('third/ref', '../bad', '120000')
  const whole = await api.scan({ url })
  assert.equal(whole.items.length, 2)
  assert.ok(whole.errors.length)
  const s = await api.scan({ url: url + '/tree/main/one' })
  assert.equal(s.items.length, 1)
  assert.equal(s.items[0].commit, gh.commit)
  gh.commit = 'b'.repeat(40)
  gh.offline = true
  const n = gh.requests.length
  assert.equal(api.commit({ token: preview(s).token }).results[0].status, 'created')
  api.release({ ticket: s.ticket })
  assert.throws(() => preview(s))
  const [row] = api.list({}).items
  const { id, revision } = row
  assert.equal(row.commit, 'a'.repeat(40))
  const body = { id, revision, category: 'Code', tags: ['demo'], note: 'saved' }
  api.notes(body)
  assert.throws(() => api.notes(body))
  assert.equal(api.list({}).items[0].note, 'saved')
  assert.equal(api.read({ id, path: 'demo/img.bin' }).text, null)
  assert.match(api.read({ id, path: 'demo/SKILL.md' }).text, /示例一/)
  assert.throws(() => api.read({ id, path: '../notes.json' }))
  assert.equal(gh.requests.length, n)
  write(join(pack(row), 'demo/notes.md'), 'tampered')
  assert.throws(() => api.read({ id }))
  assert.equal(api.list({}).errors.length, 1)
  assert.equal((await api.scan({ url: 'https://example.org/a/b' })).items.length, 0)
})
test('内部 Skill 多选、同名覆盖与个人版独立分发，拒绝伪造方向和来源', async (t) => {
  const { extract, dir, save, pack, root, home, sync } = setup(t)
  write(
    join(dir, '.claude-plugin/plugin.json'),
    manifest('sample', { skills: './.claude/skills/' }),
  )
  for (const name of ['one', 'two', 'unused', 'bad']) {
    write(
      join(dir, '.claude/skills', name, 'SKILL.md'),
      name === 'bad' ? 'missing header' : header(name),
    )
    write(join(dir, '.claude/skills', name, 'run.sh'), 'exit 42', 0o755)
  }
  write(join(dir, 'hooks/hooks.json'), '{}')
  write(join(dir, 'agents/example.md'), 'demo')
  const p = await save()
  assert.deepEqual(p.capabilities, ['Agents', 'Hooks'])
  assert.equal(p.skills.length, 4)
  assert.ok(p.skills.find((s) => s.name === 'bad').error)
  const original = fileList(dir)
  const one = join(root, 'skills/one/SKILL.md')
  write(one, header('one', 'personal'))
  const params = {
    direction: 'import',
    origin: { id: p.id, version: p.digest },
    items: [item('one', 'collection'), item('two', 'collection')],
  }
  assert.throws(() => extract.preview({ ...params, direction: 'export' }))
  assert.throws(() => extract.preview({ ...params, items: [item('unused', 'library')] }))
  assert.throws(() => extract.preview({ ...params, items: [item('bad', 'collection')] }))
  assert.throws(() =>
    extract.preview({ ...params, origin: { ...params.origin, version: 'wrong' } }),
  )
  assert.deepEqual(
    apply(extract, params).map((r) => r.status),
    ['skipped', 'created'],
  )
  assert.match(fs.readFileSync(one, 'utf8'), /personal/)
  const first = extract.preview(params)
  const overwrite = extract.preview({
    ...params,
    previous: first.token,
    items: [item('one', 'collection', true), params.items[1]],
  })
  assert.deepEqual(
    extract.commit({ token: overwrite.token }).results.map((r) => r.status),
    ['updated', 'skipped'],
  )
  assert.equal(fs.statSync(join(root, 'skills/one/run.sh')).mode & 0o111, 0o111)
  assert.equal(fs.existsSync(join(root, 'skills/unused')), false)
  write(one, header('one', 'edited'))
  assert.equal(apply(sync, outgoing('codex', item('one', 'library')))[0].status, 'created')
  assert.match(fs.readFileSync(join(home, '.codex/skills/one/SKILL.md'), 'utf8'), /edited/)
  assert.deepEqual(fileList(dir), original)
  assert.deepEqual(fileList(pack(p)), original)
  const old = extract.preview(params)
  write(join(pack(p), 'README.md'), 'changed')
  assert.ok(extract.commit({ token: old.token }).results.every((x) => x.error))
})
test('安装先核对，兼容性、手动步骤、同名冲突与 CLI 故障独立报告', async (t) => {
  const calls = []
  const { home, dir, install, api, save, pack } = setup(t, async (_, tool, args) => {
    calls.push([tool, ...args])
    if (tool === 'claude')
      throw Object.assign(Error('未找到 Claude Code 命令行工具'), { status: 400 })
    return { installed: [] }
  })
  write(join(dir, 'plugin.json'), manifest())
  const plugin = await save(),
    id = plugin.id
  assert.throws(() => install.preview({ id, targets: ['bad'] }))
  const args = { id, targets: ['claude', 'codex', 'cursor'] }
  const plan = install.preview(args)
  assert.deepEqual(
    plan.items.map((x) => x.status),
    ['install', 'install', 'manual'],
  )
  install.cancel({ token: plan.token })
  await assert.rejects(install.commit({ token: plan.token }))
  const token = install.preview(args).token
  assert.throws(() => api.commit({ token }))
  assert.equal(calls.length, 0)
  const result = await install.commit({ token })
  assert.deepEqual(
    result.results.map((x) => x.status),
    ['failed', 'failed', 'manual'],
  )
  assert.match(result.results[0].error, /未找到/)
  assert.match(result.results[1].error, /未核实/)
  assert.match(result.results[2].warning, /Cursor/)
  await assert.rejects(install.commit({ token }))
  const n = calls.length
  const old = install.preview({ id, targets: ['codex'] })
  write(join(home, '.codex/plugins/cache/a/example/2/plugin.json'), manifest())
  assert.ok((await install.commit({ token: old.token })).results[0].error)
  assert.equal(install.preview(args).items[1].status, 'blocked')
  const stale = install.preview({ id, targets: ['claude'] })
  write(join(pack(plugin), 'plugin.json'), manifest('replaced'))
  assert.ok((await install.commit({ token: stale.token })).results[0].error)
  assert.equal(calls.length, n)
})
test('独立来源分批提交，失败不撤回成功项，只有匹配格式允许自动安装', async (t) => {
  const { api, install, preview, dir, home } = setup(t)
  write(join(dir, '.claude-plugin/plugin.json'), manifest())
  const other = join(home, 'local/next/.codex-plugin/plugin.json')
  write(other, manifest())
  const p = preview(await api.scan({ custom: 'local' }))
  write(other, '{}')
  const results = api.commit({ token: p.token }).results
  assert.equal(results.filter((x) => x.status === 'created').length, 1)
  const { id } = api.list({}).items[0]
  const plan = install.preview({ id, targets: ['codex', 'claude'] })
  assert.deepEqual(
    plan.items.map((x) => x.status),
    ['blocked', 'install'],
  )
})

test('指定工具部分失败不会撤回成功目标，再次同步跳过已核对的版本', async (t) => {
  let installed
  const calls = []
  const { home, dir, install, save, pack } = setup(t, async (_, tool, args) => {
    calls.push([tool, ...args])
    if (tool === 'claude') throw Object.assign(Error('工具拒绝安装'), { status: 400 })
    if (args[1] === 'list') return { installed: installed ? [installed] : [] }
    if (args[1] === 'add') {
      const market = args[2].split('@')[1]
      fs.cpSync(dir, join(home, '.codex/plugins/cache', market, 'example/1.0.0'), {
        recursive: true,
      })
      installed = { pluginId: args[2], installed: true, version: '1.0.0' }
    }
  })
  write(join(dir, 'plugin.json'), manifest())
  const plugin = await save(),
    id = plugin.id
  const both = install.preview({ id, targets: ['codex', 'claude'] })
  const result = await install.commit({ token: both.token })
  assert.deepEqual(
    result.results.map((x) => x.status),
    ['installed', 'failed'],
  )
  const check = install.preview({ id, targets: ['codex'] })
  assert.match((await install.commit({ token: check.token })).results[0].warning, /已一致/)
  assert.equal(calls.filter(([, op, cmd]) => op === 'plugin' && cmd === 'add').length, 1)
  assert.equal(fs.existsSync(join(pack(plugin), 'plugin.json')), true)
})
test('快照旁已有陌生市场声明时保留现场，不执行登记或安装', async (t) => {
  const calls = []
  const { dir, install, save, pack } = setup(t, async (_, tool, args) => {
    calls.push([tool, ...args])
    return { installed: [] }
  })
  write(join(dir, 'plugin.json'), manifest())
  const plugin = await save()
  const plan = install.preview({ id: plugin.id, targets: ['codex'] })
  const unexpected = join(pack(plugin), '../.agents/plugins/marketplace.json')
  write(unexpected, '{"name":"other"}')
  assert.match((await install.commit({ token: plan.token })).results[0].error, /清单/)
  assert.deepEqual(calls, [['codex', 'plugin', 'list', '--json']])
  assert.equal(fs.readFileSync(unexpected, 'utf8'), '{"name":"other"}')
})

test('自定义目录拒绝项目大小写别名和下层私密区', async (t) => {
  const { home } = setup(t)
  const project = join(home, 'Work', 'Book')
  fs.mkdirSync(project, { recursive: true })
  const plugins = pluginLibrary(project, { home })
  t.after(() => plugins.close())
  const alias = await plugins.actions.scan({ custom: 'work/book' })
  assert.match(alias.errors.join(' '), /重叠/)
  write(join(home, 'Gallery/secrets/demo/plugin.json'), manifest('private'))
  write(join(home, 'Gallery/public/plugin.json'), manifest('public'))
  const scan = await plugins.actions.scan({ custom: 'Gallery' })
  assert.deepEqual(
    scan.items.map((x) => x.name),
    ['public'],
  )
})
