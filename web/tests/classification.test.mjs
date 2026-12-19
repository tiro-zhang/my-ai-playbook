import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { classification } from '../server/classification.mjs'
import { assetTrash } from '../server/trash.mjs'
import { inspect, setFields } from '../shared/markdown.mjs'
import { byteLimit } from '../shared/materials.mjs'
import {
  apply,
  fixture,
  fileList,
  header,
  item,
  outgoing,
  post,
  write,
} from './transfer-fixture.mjs'

function prepare(t) {
  const f = fixture(t)
  const { db, root } = f
  const api = classification(root, db)
  const path = 'sop/写作/任务.md'
  const ref = (path) => {
    const note = db.list().notes.find((n) => n.path === path)
    return { path, revision: note.revision }
  }
  const read = (path) => fs.readFileSync(join(root, path), 'utf8')
  const preview = (paths = [path], add = { scenes: ['短片制作'] }, remove = {}) =>
    api.preview({ items: paths.map(ref), add, remove })
  const commit = ({ token }) => api.commit({ token }).results
  return { ...f, api, path, ref, read, preview, commit }
}

test('C2/C4 增减按有效分类去重，只改标签不固化推断，显式空数组阻止推断', (t) => {
  const { root, path, read, preview, commit } = prepare(t)
  write(join(root, path), '# 任务\n')
  const tags = preview([path], { tags: [' Edit ', 'edit'] })
  assert.deepEqual(tags.items[0].before, { scenes: ['写作'], tags: [] })
  assert.deepEqual(tags.items[0].after, { scenes: ['写作'], tags: ['Edit'] })
  assert.equal(commit(tags)[0].status, 'updated')
  assert.doesNotMatch(read(path), /scenes/)
  const plan = preview([path], { scenes: ['短片制作', '写作'], tags: ['本地'] }, { tags: ['EDIT'] })
  assert.deepEqual(plan.items[0].after, { scenes: ['写作', '短片制作'], tags: ['本地'] })
  const saved = commit(plan)[0]
  assert.notEqual(saved.revision, undefined)
  const time = fs.statSync(join(root, path)).mtimeMs
  const again = preview()
  assert.equal(again.count, 0)
  assert.equal(again.token, undefined)
  assert.equal(again.items[0].status, 'unchanged')
  assert.equal(fs.statSync(join(root, path)).mtimeMs, time)
  const cleared = preview([path], {}, { scenes: ['短片制作', '写作'] })
  assert.deepEqual(cleared.items[0].after.scenes, [])
  commit(cleared)
  assert.deepEqual(inspect(path, read(path)).scenes, [])
  assert.match(read(path), /"scenes":\[\]/)
})

test('C4 八类逐项核对，只改变分类声明，保留扩展文件头、验证依据、星标、日期、附件和原始换行', (t) => {
  const { root, home, areas, db, sync, full, preview, commit, read } = prepare(t)
  const dir = full('library', 'shot')
  const paths = [
    'skills/shot/SKILL.md',
    'rules/项目/a.md',
    'contexts/个人/b.md',
    'prompts/项目/c.md',
    'tools/Codex/d.md',
    'sop/任务/e.md',
    'cases/f.md',
    'principles/g.md',
  ]
  const marker = '<!-- playbook:v1 {"tools":["IDE"],"extra":"Mixed","tags":["OLD"]} -->'
  const stamp = '<!-- playbook-status: 已验证 -->'
  const bodies = paths.map((path, i) => {
    const text =
      marker +
      '\n' +
      stamp +
      '\n# 示例 Title\n\n依据 [样本](references/start.md) \n\n' +
      (i ? '![不发布](draft-image/dummy.png)' : '工作流') +
      '\n'
    const content =
      i % 2 ? text : '\uFEFF' + (i === 0 ? header('shot', text) : text).replaceAll('\n', '\r\n')
    write(join(root, path), content)
    return content
  })
  db.favorite({ path: paths[0], active: true })
  const created = Object.fromEntries(db.list().notes.map((n) => [n.path, n.created]))
  const attachments = fileList(dir)
  delete attachments['SKILL.md']
  const original = fileList(root)
  const plan = preview(paths, { scenes: ['短片制作'], tags: ['test'] }, { tags: ['old'] })
  assert.equal(plan.count, 8)
  for (const [i, row] of plan.items.entries()) {
    assert.equal(row.path, paths[i])
    assert.deepEqual(row.before.tags, ['OLD'])
    assert.deepEqual(row.after.tags, ['test'])
    assert.deepEqual(row.after.scenes, [...row.before.scenes, '短片制作'])
  }
  assert.deepEqual(fileList(root), original)
  const results = commit(plan)
  assert.ok(results.every((r) => r.status === 'updated'))
  const data = db.list()
  for (const [i, path] of paths.entries()) {
    const n = data.notes.find((n) => n.path === path)
    assert.equal(n.created, created[path])
    assert.equal(n.revision, results[i].revision)
    assert.equal(n.info.state, '已验证')
    assert.deepEqual(n.info.tools, ['IDE'])
    assert.match(n.content, /"extra":"Mixed"/)
    assert.equal(read(path).replace(/<!-- playbook:v1 .*? -->/, marker), bodies[i])
  }
  assert.deepEqual(data.favorites, [paths[0]])
  const after = fileList(dir)
  delete after['SKILL.md']
  assert.deepEqual(after, attachments)
  assert.deepEqual(fileList(home), { '': 'dir' })
  const [result] = apply(sync, outgoing('codex', item('shot', 'library')))
  assert.equal(result.status, 'created')
  assert.doesNotMatch(fs.readFileSync(join(areas.codex, 'shot/SKILL.md'), 'utf8'), /playbook:/)
})

test('C4 验证选择和字段，草稿更新与保存的 JSON 转义后仍须可编辑', async (t) => {
  const { root, path, api, ref, preview, listen } = prepare(t)
  write(join(root, path), '# 任务')
  const one = ref(path)
  const request = { items: [one], add: { scenes: ['短片制作'] } }
  for (const req of [
    { items: [] },
    { items: [one, one] },
    { items: [{ ...one, content: 'bad' }] },
    { items: [{ ...one, path: 'skills/x/references/b.md' }] },
    { items: [{ ...one, path: 'inbox/y.md' }] },
    { items: [{ ...one, path: '../a.md' }] },
    { add: {} },
    { add: { tools: ['IDE'] } },
    { add: { tags: ['  '] } },
    { add: { tags: ['Edit'] }, remove: { tags: [' edit '] } },
    { remove: { scenes: ['短片制作'] } },
    { extra: 1 },
  ])
    assert.throws(() => api.preview({ ...request, ...req }))
  const url = await listen()
  assert.equal(
    (await post(url, 'classification/preview', request, 'http://example.invalid')).status,
    403,
  )
  assert.equal((await post(url, 'classification/preview', request)).status, 200)
  const values = ['"'.repeat(2 ** 21), 'a'.repeat(byteLimit - 350)]
  for (const value of values) {
    write(join(root, path), '# 任务\n' + value)
    const result = preview()
    assert.equal(result.count, 0)
    assert.match(result.items[0].error, /4 MiB/)
  }
})

test('C4/C5 凭据不接受追加正文，不能串用、撤销后使用、过期、重启后提交或重放', (t) => {
  const { root, db, api, path, preview, commit, read } = prepare(t)
  write(join(root, path), '# 任务')
  const first = preview()
  assert.throws(() => api.commit({ token: first.token, content: '替换' }))
  assert.throws(() => classification(root, db).commit({ token: first.token }), { status: 409 })
  const trash = assetTrash(root, db)
  const other = trash.preview({ action: 'trash', paths: [path] })
  assert.throws(() => commit(other), { status: 409 })
  assert.throws(() => trash.commit({ token: first.token }), { status: 409 })
  api.cancel({ token: first.token })
  assert.throws(() => commit(first), { status: 409 })
  const second = preview()
  const now = Date.now()
  const clock = t.mock.method(Date, 'now', () => now + 600001)
  assert.throws(() => commit(second), { status: 409 })
  clock.mock.restore()
  assert.equal(read(path), '# 任务')
  const third = preview()
  assert.equal(commit(third)[0].status, 'updated')
  assert.throws(() => commit(third), { status: 409 })
})

test('C5 部分成功，重复声明、版本更改、回收、同字节替换、坏编码及无效 Skill 不被误写', (t) => {
  const { root, path, db, preview, commit, read, ref } = prepare(t)
  const paths = [
    path,
    'cases/坏.md',
    'tools/更新.md',
    'rules/移走.md',
    'principles/替换.md',
    'contexts/编码.md',
    'skills/x/SKILL.md',
    'cases/已分类.md',
  ]
  const marker = '<!-- playbook:v1 {} -->\n'
  const bodies = [
    '# 旧稿',
    marker + marker + '正文',
    '# 先前',
    '# 原件',
    '# 同文',
    Buffer.of(255, 0),
    '没有文件头',
    setFields('# 已有', { scenes: ['短片制作'] }),
  ]
  for (const [i, p] of paths.entries()) write(join(root, p), bodies[i])
  const old = ref(path)
  const draft = db.drafts.save({
    fields: { category: 'sop', name: '旧稿', text: '未保存', path, base: old.revision },
  })
  const drafts = join(root, '.playbook/drafts')
  const plan = preview(paths)
  assert.equal(plan.count, 4)
  write(join(root, paths[2]), '# 外部更改')
  apply(assetTrash(root, db), { action: 'trash', paths: [paths[3]] })
  const trash = join(root, '.playbook/trash')
  const prior = fileList(trash)
  const replace = join(root, paths[4])
  write(replace + '.tmp', bodies[4])
  fs.renameSync(replace + '.tmp', replace)
  const before = fileList(drafts)
  const results = commit(plan)
  assert.deepEqual(
    results.map((r) => r.status),
    ['updated', 'blocked', 'conflict', 'conflict', 'conflict', 'blocked', 'blocked', 'unchanged'],
  )
  assert.match(results[1].error, /声明/)
  assert.equal(read(paths[1]), bodies[1])
  assert.equal(read(paths[2]), '# 外部更改')
  assert.equal(read(paths[4]), bodies[4])
  assert.deepEqual(fileList(trash), prior)
  assert.deepEqual(fileList(drafts), before)
  assert.throws(() => db.save({ ...old, content: '未保存', draft }), { status: 409 })
  assert.deepEqual(fileList(drafts), before)
  assert.match(read(path), /短片制作/)
  const retry = preview([paths[2], paths[4]])
  assert.ok(commit(retry).every((r) => r.status === 'updated'))
  assert.equal(ref(path).revision, results[0].revision)
})

test('C5 逐项隔离读写失败，写后回读不确定时提示手动核对', (t) => {
  const { root, preview, commit, read } = prepare(t)
  const paths = ['cases/读取.md', 'cases/写入.md', 'cases/回读.md', 'cases/其余.md']
  for (const path of paths) write(join(root, path), '# 测试')
  const plan = preview(paths)
  const readFile = fs.readFileSync,
    rename = fs.renameSync
  let published = false
  const a = t.mock.method(fs, 'readFileSync', (file, ...args) => {
    if (file === join(root, paths[0]) || (published && file === join(root, paths[2])))
      throw Error('读取失败')
    return readFile(file, ...args)
  })
  const b = t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === join(root, paths[1])) throw Error('写入失败')
    rename(from, to)
    if (to === join(root, paths[2])) published = true
  })
  const results = commit(plan)
  a.mock.restore()
  b.mock.restore()
  assert.deepEqual(
    results.map((r) => r.status),
    ['failed', 'failed', 'uncertain', 'updated'],
  )
  assert.match(results[2].error, /核对磁盘/)
  assert.deepEqual(
    paths.map((path) => read(path).includes('短片制作')),
    [false, false, true, true],
  )
})
