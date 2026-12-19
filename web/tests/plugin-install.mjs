// Explicit integration check: real CLIs, isolated HOME, inert synthetic package.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fixture, write, header, post, fileList } from './transfer-fixture.mjs'

const f = fixture()
try {
  const base = await f.listen(),
    { home } = f
  const api = async (act, data) => {
    const r = await post(base, 'plugins/' + act, data)
    const j = await r.json()
    assert.ok(r.ok, j.error)
    return j
  }
  const path = join(home, 'sample')
  const hosts = ['codex', 'claude']
  for (const host of hosts)
    write(
      join(path, '.' + host + '-plugin/plugin.json'),
      JSON.stringify({ name: 'sample-plugin', version: '1.0.0', description: 'Fixture' }),
    )
  write(join(path, 'skills/sample/SKILL.md'), header('sample'))
  const s = await api('scan', { custom: 'sample' })
  assert.equal(s.items.length, 1)
  const { id } = s.items[0]
  const p = await api('preview', { ticket: s.ticket, ids: [id] })
  assert.equal((await api('commit', { token: p.token })).results[0].status, 'created')
  const preview = () => api('install/preview', { id, targets: hosts })
  const plan = await preview()
  await api('install/cancel', { token: plan.token })
  assert.deepEqual(fs.readdirSync(home), ['sample'])
  const commit = async () =>
    (await api('install/commit', { token: (await preview()).token })).results
  const first = await commit()
  console.log(first)
  assert.deepEqual(
    first.map((x) => x.status),
    ['installed', 'installed'],
  )
  const market = 'playbook-' + id.slice(0, 20)
  const env = {
    HOME: home,
    CODEX_HOME: join(home, '.codex'),
    CLAUDE_CONFIG_DIR: join(home, '.claude'),
    PATH: process.env.PATH,
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  }
  for (const host of hosts) {
    const run = (args) =>
      execFileSync(host, args, { cwd: home, env, timeout: 45000, encoding: 'utf8' })
    const data = JSON.parse(run(['plugin', 'list', '--json']))
    const rows = host === 'codex' ? data.installed : data
    assert.equal(rows.length, 1)
    assert.equal(rows[0].version, '1.0.0')
    assert.equal(rows[0].pluginId ?? rows[0].id, 'sample-plugin@' + market)
    assert.deepEqual(
      fileList(join(home, '.' + host, 'plugins/cache', market, 'sample-plugin/1.0.0')),
      fileList(path),
    )
    console.log(run(['--version']).trim(), 'verified local plugin and files')
  }
  const again = await commit()
  console.log(again)
  assert.ok(again.every((r) => r.status === 'skipped' && r.warning.includes('已一致')))
  const single = join(home, 'single')
  write(
    join(single, '.codex-plugin/plugin.json'),
    JSON.stringify({ name: 'single-sample', version: '1.0.0', description: 'Single host example' }),
  )
  write(join(single, 'skills/demo/SKILL.md'), header('demo'))
  const found = await api('scan', { custom: 'single' })
  const singleId = found.items[0].id
  const one = await api('preview', { ticket: found.ticket, ids: [singleId] })
  await api('commit', { token: one.token })
  const other = fileList(join(home, '.claude'))
  const selected = await api('install/preview', { id: singleId, targets: ['codex'] })
  assert.equal(
    (await api('install/commit', { token: selected.token })).results[0].status,
    'installed',
  )
  assert.deepEqual(fileList(join(home, '.claude')), other)
  console.log('Single target verified')
} finally {
  f.cleanup()
}
