import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { app } from '../server/main.mjs'
import { library } from '../server/library.mjs'
import { inspect, relative, destination, setFields, setState } from '../shared/markdown.mjs'

function fixture(t) {
  const root = fs.mkdtempSync(join(tmpdir(), 'playbook-management-'))
  t.after(() => fs.rmSync(root, { force: true, recursive: true }))
  fs.cpSync(new URL('../../templates', import.meta.url), join(root, 'templates'), { recursive: true })
  return { root, db: library(root) }
}
const source = 'inbox/评审 例(一).md'
const sop = 'sop/软件研发/评审.md'
const skill = 'skills/review/SKILL.md'
const header = '---\r\nname: review\r\ndescription: 使用条件\r\ncustom: [x, y]\r\n---\r\n'
const code =
  '```md\r\n# 示例\r\n<!-- playbook-status: 已验证 -->\r\n[收件箱原文](../../inbox/示例.md)\r\n```'
const format = {
  scenes: ['软件研发', '个人生产力'],
  tools: [' Codex ', 'codex', ' '],
  tags: ['评审', 'a-->b'],
}
test('七个目录的旧记录、收藏、跨库分类和来源回读', (t) => {
  const { db, root } = fixture(t)
  const other = fixture(t)
  const content = setFields('# 评审\n\n[收件箱原文](' + relative(sop, source) + ')\n\n' + code, format)
  const items = {
    [source]: '用户原文',
    [sop]: content,
    [skill]: header + code,
    'tools/Codex/使用.md': '自定义',
    'prompts/编程开发/提示词.md': '# 测试',
    'principles/核对.md': '无标题',
    'cases/一次.md': '# 结果',
  }
  for (const [path, text] of Object.entries(items)) db.save({ path, content: text })
  fs.writeFileSync(join(root, 'cases', 'hidden.local.md'), '不公开')
  fs.mkdirSync(join(root, 'private'))
  fs.writeFileSync(join(root, 'private', 'x.md'), '私有')
  const before = fs.statSync(join(root, source)).mtimeMs
  db.favorite({ path: source, active: true })
  const notes = db.list().notes
  assert.equal(notes.length, 7)
  assert.equal(notes.filter((n) => !n.path.startsWith('inbox/')).length, 6)
  assert.equal(fs.statSync(join(root, source)).mtimeMs, before)
  for (const n of notes) assert.equal(n.content, items[n.path])
  const lookup = (path) => notes.find((n) => n.path === path).info
  assert.deepEqual(lookup(sop).scenes, format.scenes)
  assert.deepEqual(lookup(sop).tools, ['Codex'])
  assert.deepEqual(lookup(sop).tags, format.tags)
  assert.deepEqual(lookup(sop).sources, [source])
  assert.deepEqual(lookup('tools/Codex/使用.md').scenes, [])
  assert.deepEqual(lookup('tools/Codex/使用.md').tools, ['Codex'])
  assert.deepEqual(lookup('prompts/编程开发/提示词.md').scenes, ['编程开发'])
  assert.equal(lookup('principles/核对.md').title, '核对')
  other.db.save({ path: sop, content })
  assert.deepEqual(other.db.list().notes[0].info, lookup(sop))
  assert.deepEqual(inspect(sop, setFields('# 自定义', { scenes: [] })).scenes, [])
  assert.equal(destination(sop, '../../../inbox/x.md'), '')
  assert.equal(destination(sop, '..%2f../inbox/x.md'), '')
})
test('Skill 分类最小改写、原始 CRLF、自定义字段与声明保护', () => {
  const original =
    header + '<!-- playbook:v1 {"extra":{"x":"保留"}} -->\r\n# 标题\r\n' + code + '\r\n自定义段落'
  const next = setFields(original, { tags: ['标签'] })
  assert.equal(next, original.replace('}} -->', '},"tags":["标签"]} -->'))
  assert.equal(inspect(skill, next).description, '使用条件')
  assert.deepEqual(inspect(skill, next).sources, [])
  const marker = '<!-- playbook:v1 {} -->'
  for (const bad of [
    marker + '\n' + marker,
    '# 标题\n' + marker,
    '<!-- playbook:v2 {} -->',
    '<!-- playbook:v1 {"tools":[1]} -->',
    '<!-- playbook:v1 xxx -->',
  ]) {
    assert.ok(inspect(sop, bad).warning)
    assert.throws(() => setFields(bad, format))
  }
})
test('状态优先级、前后两处同步、验证依据和示例不变', () => {
  const line = '适用工具　Codex · 待验证 · 最近验证　原有实测依据'
  const stamp = '<!-- playbook-status: 已验证 -->'
  assert.equal(inspect(sop, code).state, '待验证')
  const text = [line, stamp, code].join('\r\n\r\n')
  assert.equal(inspect(sop, text).state, '已验证')
  assert.equal(
    setState(text, '需复查'),
    [line.replace('待验证', '需复查'), stamp.replace('已验证', '需复查'), code].join('\r\n\r\n'),
  )
  assert.equal(inspect(sop, setState(code, '需复查')).state, '需复查')
})
test('提取指定提示词和同名标题，保留变量和缩进', () => {
  const path = 'prompts/示例.md'
  const first = '```test\ninput\n```'
  const prompt = '  {{name}}\n    {{title}} C++'
  const doc = first + '\n\n## 可直接复制的提示词\n\n```txt\n' + prompt + '\n```\n\n## 操作\n\n## 操作'
  assert.equal(inspect(path, first).prompt, 'input')
  assert.equal(inspect(path, doc).prompt, prompt)
  assert.equal(inspect(sop, doc).prompt, undefined)
  assert.equal(inspect(path, '正文').prompt, undefined)
  assert.equal(inspect(path, doc).headings.at(-1).anchor, '操作-1')
})
const fields = { name: '演练', category: 'sop', text: '# 测试' }
test('草稿重启、版本并发、撤销与存储边界', (t) => {
  const { db, root } = fixture(t)
  const a = db.drafts.save({ fields })
  const b = db.drafts.save({ fields })
  assert.notEqual(a.id, b.id)
  assert.deepEqual(library(root).drafts.read(a.id).fields, fields)
  const latest = db.drafts.save({ ...a, fields: { ...fields, text: '更新' } })
  assert.throws(() => db.drafts.save({ ...a, fields }), { status: 409 })
  assert.throws(() => db.drafts.discard(a), { status: 409 })
  assert.throws(() => db.drafts.save({ id: '../foreign', fields }))
  assert.deepEqual(db.list().notes, [])
  db.drafts.discard(latest)
  assert.throws(() => db.drafts.save({ ...latest, fields }), { status: 409 })
  assert.deepEqual(
    db.drafts.list().map((x) => x.id),
    [b.id],
  )
  const file = join(root, '.playbook', 'drafts', b.id, 'entry.json')
  fs.linkSync(file, join(root, 'copy'))
  assert.throws(() => db.drafts.read(b.id))
  fs.unlinkSync(file)
  fs.symlinkSync(join(root, 'copy'), file)
  assert.throws(() => db.drafts.discard(b))
  const other = fixture(t)
  fs.symlinkSync(root, join(other.root, '.playbook'))
  assert.throws(() => other.db.drafts.save({ fields }))
})
test('校验静态图片、隔离草稿、按最终路径发布和清理', async (t) => {
  const { db, root } = fixture(t)
  const a = db.drafts.save({ fields }),
    b = db.drafts.save({ fields })
  const img = sharp({ create: { width: 12, height: 12, channels: 3, background: '#fedcca' } })
  const png = await img.png().toBuffer()
  for (const [file, type] of [
    [Buffer.from('<svg/>'), 'image/png'],
    [png, 'image/jpeg'],
    [png.subarray(0, 45), 'image/png'],
    [Buffer.alloc(4194305), 'image/png'],
  ])
    await assert.rejects(db.drafts.upload(a.id, file, type))
  for (const type of ['jpeg', 'webp'])
    await db.drafts.upload(a.id, await img.toFormat(type).toBuffer(), 'image/' + type)
  const { name } = await db.drafts.upload(a.id, png, 'image/png')
  assert.throws(() => db.drafts.image(b.id, name))
  assert.throws(() => db.drafts.image(a.id, '../' + name))
  const content = '# 标题\n\n![演练](draft-image/' + name + ')'
  assert.throws(() => db.save({ path: sop, content, draft: b }))
  assert.throws(() => db.save({ path: sop, content }))
  db.save({ path: sop, content, draft: a })
  assert.equal(db.list().notes[0].content, content.replace('draft-image/', '../../assets/'))
  assert.deepEqual(fs.readdirSync(join(root, 'assets')), [name])
  assert.deepEqual(db.asset('assets/' + name), png)
  const late = db.drafts.upload(b.id, png, 'image/png')
  db.drafts.discard(b)
  await assert.rejects(late)
  assert.deepEqual(db.drafts.list(), [])
})
test('HTTP 草稿写入、单图读取、来源、大小与冒用限制', async (t) => {
  const { root } = fixture(t)
  const server = app(root)
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  t.after(() => server.close())
  const origin = 'http://127.0.0.1:' + server.address().port
  const post = (path, body, content = 'application/json', from = origin) =>
    fetch(origin + '/api/' + path, {
      method: 'POST',
      body,
      headers: { origin: from, 'Content-Type': content },
    })
  const body = JSON.stringify({ fields })
  assert.equal((await post('drafts', body, undefined, 'https://example.invalid')).status, 403)
  const ref = await (await post('drafts', body)).json()
  const path = 'drafts/' + ref.id + '/images'
  assert.equal((await post(path, 'bad', 'image/svg+xml')).status, 403)
  assert.equal((await post(path, Buffer.alloc(4194305), 'image/png')).status, 413)
  assert.equal((await post(path, 'bad', 'image/png', 'https://example.invalid')).status, 403)
  const png = await sharp({ create: { width: 1, height: 1, channels: 3, background: 'red' } })
    .png()
    .toBuffer()
  const { name } = await (await post(path, png, 'image/png')).json()
  const url = origin + '/api/' + path + '/' + name
  assert.equal((await fetch(url, { headers: { origin: 'https://example.invalid' } })).status, 403)
  assert.deepEqual(Buffer.from(await (await fetch(url)).arrayBuffer()), png)
})
test('图片标题与地址相同时只替换目的地，引用式临时地址阻止发布，保留围栏示例', async () => {
  const { publishLinks } = await import('../shared/markdown.mjs')
  const ref = 'draft-image/example.png',
    sample = '```md\n![](' + ref + ')\n```'
  const image = '![图](' + ref + ' "' + ref + '")'
  const doc = image + '\n\n' + sample
  assert.equal(
    publishLinks(sop, doc, () => 'assets/example.png'),
    doc.replace(ref, '../../assets/example.png'),
  )
  assert.throws(() => publishLinks(sop, '![图][id]\n\n[id]: ' + ref, () => assert.fail('不应发布')), {
    status: 400,
  })
  const onlyHeader = header.trimEnd()
  assert.equal(
    setFields(onlyHeader, { tags: [] }),
    onlyHeader + '\r\n<!-- playbook:v1 {"tags":[]} -->\r\n',
  )
})
test('收件箱原文在当前窗口未刷新时改变，拒绝发布过期整理并保留草稿', (t) => {
  const { root, db } = fixture(t)
  const note = db.save({ path: source, content: '初稿' })
  const draft = db.drafts.save({ fields: { ...fields, source: note } })
  const target = {
    path: sop,
    content: fields.text + '\n\n[收件箱原文](' + relative(sop, source) + ')',
    draft,
  }
  fs.writeFileSync(join(root, source), '新版')
  assert.throws(() => db.save(target), { status: 409 })
  assert.equal(db.drafts.read(draft.id).fields.source.revision, note.revision)
  assert.equal(db.list().notes.length, 1)
  assert.equal(db.list().notes[0].content, '新版')
})
test('草稿目录存在异常文件时不部分清除，无论清理成功与否都准确反馈正文结果', (t) => {
  const { root, db } = fixture(t)
  const draft = db.drafts.save({ fields })
  const dir = join(root, '.playbook/drafts', draft.id)
  fs.writeFileSync(join(dir, 'unknown'), '不属于草稿的文件')
  assert.throws(() => db.drafts.discard(draft))
  const result = db.save({ path: sop, content: fields.text, draft })
  assert.match(result.warning, /草稿未能清理/)
  assert.equal(db.drafts.read(draft.id).fields.text, fields.text)
  assert.equal(db.list().notes[0].revision, result.revision)
})
