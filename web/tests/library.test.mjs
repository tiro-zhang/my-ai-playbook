import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { library } from '../server/library.mjs'
import { app } from '../server/main.mjs'

function setup(t) {
  const root = fs.mkdtempSync(join(tmpdir(), 'playbook-test-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.cpSync(new URL('../../templates', import.meta.url), join(root, 'templates'), {
    recursive: true,
  })
  return { db: library(root), root }
}
const path = 'prompts/写作表达/会议待办.md'
const content = '# 会议待办\n\n提取明确的负责人'
test('空库仅有模板，创建、读取、编辑及收藏使用真实文件', (t) => {
  const { db, root } = setup(t)
  assert.deepEqual(db.list().notes, [])
  assert.deepEqual(Object.keys(db.list().templates).sort(), [
    'case',
    'context',
    'principle',
    'prompt',
    'rule',
    'skill',
    'sop',
    'tool',
  ])
  db.save({ path, content })
  const [first] = db.list().notes
  assert.equal(first.content, content)
  db.save({ ...first, content: '已更新' })
  assert.equal(library(root).list().notes[0].created, first.created)
  db.favorite({ path, active: true })
  assert.deepEqual(library(root).list().favorites, [path])
  assert.equal(fs.readFileSync(join(root, path), 'utf8'), '已更新')
  assert.deepEqual(db.favorite({ path, active: false }), [])
})
test('拒绝重复创建、外部修改后覆盖和已移走文件的重建', (t) => {
  const { db, root } = setup(t)
  db.save({ path, content })
  const [first] = db.list().notes
  assert.throws(() => db.save({ path, content: '冲突' }), { status: 409 })
  fs.writeFileSync(join(root, path), '外部修改')
  assert.throws(() => db.save(first), { status: 409 })
  assert.equal(db.list().notes[0].content, '外部修改')
  fs.unlinkSync(join(root, path))
  assert.throws(() => db.save(first), { status: 409 })
})
test('路径、私有文件、链接和偏好文件均受限制', (t) => {
  const { db, root } = setup(t)
  db.save({ path, content })
  fs.symlinkSync(join(root, 'templates'), join(root, 'inbox'))
  fs.symlinkSync(join(root, path), join(root, 'prompts', 'link.md'))
  fs.renameSync(join(root, '.playbook'), join(root, '.prior'))
  fs.symlinkSync(join(root, 'templates'), join(root, '.playbook'))
  for (const bad of [
    'templates/prompt.md',
    'private/n.md',
    '/tmp/a.md',
    'tools/../README.md',
    'cases/.git/n.md',
    'cases/a.local.md',
    'inbox/prompt.md',
    'prompts/link.md',
    'sop/a.js',
  ])
    assert.throws(() => db.save({ path: bad, content }))
  assert.throws(() => db.favorite({ path, active: true }))
  fs.unlinkSync(join(root, '.playbook'))
  fs.renameSync(join(root, '.prior'), join(root, '.playbook'))
  assert.equal(db.list().notes.length, 1)
  assert.throws(() => db.asset('../private/test.png'))
})
test('Skill 标识和目录一致', (t) => {
  const { db } = setup(t)
  const skill = 'skills/meeting-notes/SKILL.md'
  assert.throws(() => db.save({ path: skill, content }))
  db.save({ path: skill, content: '---\nname: meeting-notes\n---\n# 会议记录' })
  assert.equal(db.list().notes[0].path, skill)
})
test('HTTP 只接受同源保存，静态文件白名单，读回及冲突状态码', async (t) => {
  const { root } = setup(t)
  const server = app(root)
  await new Promise((resolve, reject) => server.on('error', reject).listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const base = 'http://127.0.0.1:' + server.address().port
  const post = (origin) =>
    fetch(base + '/api/save', {
      method: 'POST',
      body: JSON.stringify({ path, content }),
      headers: { origin, 'content-type': 'application/json' },
    })
  assert.equal((await post('https://example.org')).status, 403)
  assert.equal((await fetch(base + '/README.md')).status, 404)
  assert.equal((await post(base)).status, 200)
  assert.equal((await post(base)).status, 409)
  const result = await (await fetch(base + '/api/library')).json()
  assert.equal(result.notes[0].content, content)
})

test('旧库首次打开不建目录，八类可有同名条目，分类和收件箱各自独立', (t) => {
  const { root, db } = setup(t)
  const old = ['prompts', 'sop', 'tools', 'cases', 'principles', 'inbox']
  for (const area of old) db.save({ path: area + '/同名.md', content: '# 同名' })
  db.save({ path: 'skills/sample/SKILL.md', content: '---\nname: sample\n---\n# 同名' })
  const snapshot = () => old.map((area) => fs.readFileSync(join(root, area, '同名.md'), 'utf8'))
  const before = snapshot()
  assert.equal(db.list().notes.length, 7)
  for (const dir of ['rules', 'contexts']) {
    assert.ok(!fs.existsSync(join(root, dir)))
    const fields = { name: '同名', category: dir, folder: '项目', text: '# 同名' }
    const ref = db.drafts.save({ fields })
    assert.deepEqual(db.drafts.read(ref.id).fields, fields)
    db.save({ path: dir + '/项目/同名.md', content: fields.text, draft: ref })
  }
  const { folders, notes } = db.list()
  assert.equal(notes.filter((n) => !n.path.startsWith('inbox/')).length, 8)
  assert.equal(new Set(notes.map((n) => n.path)).size, 9)
  assert.deepEqual(folders.rules, ['项目'])
  assert.deepEqual(folders.contexts, ['项目'])
  assert.deepEqual(snapshot(), before)
  assert.deepEqual(db.drafts.list(), [])
})

test('两类新资产拒绝保留名、越界、大小写或等价字符冲突，以及指向配置的链接', (t) => {
  const { root, db } = setup(t)
  fs.writeFileSync(join(root, 'AGENTS.md'), '原件')
  for (const dir of ['rules', 'contexts']) {
    for (const filename of [
      'agents.md',
      'AGENTS.oVeRRide.md',
      'cLauDE.md',
      'CLAUDE.local.md',
      '../x.md',
      '.a.md',
    ]) {
      assert.throws(() => db.save({ path: dir + '/项目/' + filename, content: '副本' }))
    }
    assert.ok(!fs.existsSync(join(root, dir)))
    db.save({ path: dir + '/项目/Café.md', content: '不变' })
    for (const name of ['Café', 'CAFÉ', 'Cafe\u0301'])
      assert.throws(() => db.save({ path: dir + '/项目/' + name + '.md', content: '新值' }))
    fs.symlinkSync(join(root, 'AGENTS.md'), join(root, dir, '项目/规则.md'))
    fs.symlinkSync(root, join(root, dir, '链接'))
    assert.throws(() => db.save({ path: dir + '/项目/规则.md', content: '新值' }))
    assert.throws(() => db.save({ path: dir + '/链接/内容.md', content: '新值' }))
    fs.writeFileSync(join(root, dir, 'AGENTS.md'), '配置')
  }
  assert.deepEqual(
    db.list().notes.map((n) => n.content),
    ['不变', '不变'],
  )
  assert.equal(fs.readFileSync(join(root, 'AGENTS.md'), 'utf8'), '原件')
  assert.ok(!fs.existsSync(join(root, '内容.md')))
})

test('仅保留旧六份模板的资料库可直接打开和新增两类资产，不会补写模板', (t) => {
  const { root, db } = setup(t)
  for (const model of ['rule', 'context']) fs.unlinkSync(join(root, 'templates/' + model + '.md'))
  const names = fs.readdirSync(join(root, 'templates'))
  db.save({ path: 'cases/旧例.md', content: '# 记录' })
  const { notes, templates, folders } = db.list()
  assert.equal(notes.length, 1)
  assert.equal(Object.keys(templates).length, 6)
  assert.deepEqual(folders.contexts, [])
  for (const area of ['rules', 'contexts'])
    db.save({ path: area + '/项目/同名.md', content: '文档' })
  assert.equal(db.list().notes.length, 3)
  assert.deepEqual(fs.readdirSync(join(root, 'templates')), names)
  assert.equal(fs.readFileSync(join(root, 'cases/旧例.md'), 'utf8'), '# 记录')
})
