import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import fs from 'node:fs'
import { EventEmitter } from 'node:events'
import { write, header, fileList, post } from './transfer-fixture.mjs'
import { snapshots, story } from './snapshot-fixture.mjs'
import { groupSnapshots, mergeSnapshotHits } from '../shared/snapshot-results.mjs'
import { matchCandidates } from '../shared/keywords.mjs'
import { snapshotSearch } from '../server/snapshot-search.mjs'
import { hash } from '../server/files.mjs'

test('U2/U3 · 全词满足的层次优先于标题局部命中，符号、长描述与否定语境保留', async (t) => {
  const f = snapshots(t)
  const dir = f.plugin('studio', '1', { description: '甲'.repeat(700) + '模板工坊' })
  story(dir)
  const other = f.plugin('second')
  write(join(other, 'skills/mix/SKILL.md'), header('mix', '分镜 配乐'))
  write(join(dir, 'skills/treatment/one.txt'), '配乐')
  await f.save()
  f.pack('library', 'camera', '分镜 配乐')
  write(join(f.root, 'rules/分镜.md'), '# 分镜')
  const { search } = await f.searcher()
  const before = fileList(f.base)
  const hits = groupSnapshots((await search('分镜')).items)
  assert.deepEqual(
    hits.map(([x]) => x.tier),
    [0, 1, 1, 2],
  )
  assert.equal(hits[0][0].title, 'treatment')
  assert.match(hits[0][0].evidence[0].snippet, /分镜描述/)
  const { offset, length } = hits[0][0].evidence[0].position
  assert.equal(
    fs.readFileSync(join(dir, hits[0][0].entry), 'utf8').slice(offset, offset + length),
    '分镜',
  )
  assert.equal(hits.at(-1)[0].evidence.length, 2)
  assert.match(hits.at(-1)[0].evidence[0].positions[0].snippet, /禁止多分镜剪辑/)
  assert.equal((await search('模板工坊')).items[0].name, 'studio')
  assert.deepEqual(
    groupSnapshots((await search('分镜 配乐')).items).map(([x]) => x.title),
    ['mix', 'treatment'],
  )
  const joint = (await search('视频  c++ {{镜头}}')).items
  assert.equal(joint.length, 1)
  assert.deepEqual(
    joint[0].evidence.map((e) => e.label),
    ['描述', '附件'],
  )
  assert.equal((await search('C++ 分镜正文')).items.length, 0)
  assert.equal((await search('摄影机位 负片冲洗')).items.length, 0)
  const notes = f.db.list().notes
  const personal = matchCandidates(
    notes,
    { page: 'search', query: '分镜 配乐' },
    [],
    [{ path: 'rules/分镜.md', matched: [1] }],
  )
  assert.deepEqual(
    personal.results.map((x) => x.path),
    ['skills/camera/SKILL.md', 'rules/分镜.md'],
  )
  assert.deepEqual(fileList(f.base), before)
})

test('U2/B2/B3 · 成员按完整目录归属，样例不提升，冲突目录不回落，纯 MCP 独立命中', async (t) => {
  const f = snapshots(t)
  const dir = f.plugin('demo', '1', { skills: ['skills', 'extra', 'skills/a/inside'] })
  for (const path of [
    'skills/a',
    'skills/aa',
    'skills/repeat',
    'extra/repeat',
    'skills/a/inside/deep',
  ]) {
    write(join(dir, path, 'SKILL.md'), header(path.split('/').at(-1), '锚点'))
    write(join(dir, path, 'guide.txt'), '物料 ' + path)
  }
  write(join(dir, 'skills/bad/SKILL.md'), 'broken')
  write(join(dir, 'skills/bad/bad.md'), '无效包片段')
  write(join(dir, 'skills/a/examples/x/SKILL.md'), header('x', '嵌套范例'))
  write(join(dir, 'skills/aa/甲.txt'), '仅左')
  write(join(dir, 'skills/aa/乙.txt'), '仅右')
  write(join(dir, 'skills/a/不同路径.MARKDOWN'), '内容')
  f.plugin('only', '2', { mcpServers: {} })
  const items = await f.save()
  const { search } = await f.searcher()
  assert.deepEqual((await search('物料')).items.map((x) => x.title).sort(), ['a', 'aa', 'deep'])
  assert.deepEqual(
    (await search('嵌套范例')).items.map((x) => x.title),
    ['a'],
  )
  assert.equal((await search('无效包片段')).items.length, 0)
  assert.equal((await search('仅左 仅右')).items.length, 0)
  const [hit] = (await search('不同路径')).items
  assert.equal(hit.evidence[0].positions[0].offset, -1)
  assert.equal((await search('mcp')).items[0].title, 'only')
  const { id, revision } = items.find((x) => x.name === 'demo')
  f.api.notes({ id, revision, category: '后期', tags: ['标签'], note: '独立备注' })
  const result = await search('独立备注 标签 后期')
  assert.deepEqual(
    result.items.map((x) => x.title),
    ['demo'],
  )
  assert.equal(groupSnapshots(result.items, 'skills').length, 0)
  assert.equal((await search('嵌套范例', { category: '前期' })).items.length, 0)
})

test('U4/B2 · 同源同版本号的不同快照可区分，先按分类和版本匹配再聚合父项', async (t) => {
  const f = snapshots(t)
  for (const [source, slot] of [
    ['A', 'one'],
    ['A', 'two'],
    ['B', 'one'],
  ]) {
    const dir = f.plugin('same', '1.0', {}, source, slot)
    write(
      join(dir, 'skills/cut/SKILL.md'),
      header('cut', slot === 'one' ? '剪辑 旧有' : '剪辑 新增'),
    )
    if (slot === 'one')
      write(join(dir, 'skills/legacy/SKILL.md'), header('legacy', '剪辑 旧版独有'))
  }
  const rows = await f.save()
  const old = rows.find((x) => x.path === 'A/same/one')
  f.api.notes({ id: old.id, revision: old.revision, category: '复古', tags: [], note: '' })
  const { search } = await f.searcher()
  const { items } = await search('剪辑')
  assert.equal(groupSnapshots(items, 'skills').length, 4)
  const groups = groupSnapshots(items, 'plugins')
  assert.deepEqual(groups.map((x) => x.length).sort(), [1, 2])
  assert.equal(groups.flat().find((x) => x.id === old.id).members.length, 2)
  assert.deepEqual(
    (await search('剪辑', { category: '复古' })).items.map((x) => x.id),
    [old.id, old.id],
  )
  assert.equal((await search('旧有 新增')).items.length, 0)
  assert.equal((await search('旧版独有 新增')).items.length, 0)
  assert.deepEqual(groupSnapshots((await search('剪辑')).items, 'plugins'), groups)
})

test('U1/U5/U8 · 收藏仅查本机固定提交，许可和脚本不贡献命中，阅读复核版本和标注', async (t) => {
  const f = snapshots(t)
  f.gh.add('one/demo/guides/sample.md', '演示检索')
  f.gh.add('one/demo/.hidden/readme.md', '未公开文档')
  const [row] = await f.collect('one/demo')
  const { search, base } = await f.searcher()
  const count = f.gh.requests.length
  const opts = { source: 'collection' }
  const [hit] = (await search('演示检索', opts)).items
  assert.equal(hit.id, row.id)
  assert.equal(hit.commit, f.gh.commit)
  assert.equal((await search('license', opts)).items.length, 0)
  assert.equal((await search('未公开文档', opts)).items.length, 0)
  assert.equal((await search('exit 42', opts)).items.length, 0)
  const req = { id: hit.id, stamp: hit.stamp, version: hit.version, path: hit.evidence[0].file }
  const read = (data) => post(base, 'skill-collection/read', { ...req, ...data })
  assert.equal((await (await read()).json()).text, '演示检索')
  assert.equal((await read({ path: '../../source.json' })).status, 400)
  assert.equal((await read({ license: true, path: 'LICENSE' })).status, 409)
  assert.equal((await post(base, 'plugins/read', { id: hit.id, stamp: hit.stamp })).status, 400)
  f.collection.notes({
    id: row.id,
    revision: row.revision,
    version: row.version,
    note: '新备注',
    tags: [],
  })
  assert.equal((await read()).status, 409)
  assert.equal((await search('新备注', opts)).items.length, 1)
  assert.equal(f.gh.requests.length, count)
})

test('U8 · 8 MiB 边界、扩展名、隐藏/私有/可执行/异常文本及链接隔离', async (t) => {
  const f = snapshots(t)
  const dir = f.plugin('safe')
  write(join(dir, 'exact.TxT'), 'x'.repeat(8 * 1024 * 1024 - 6) + 'needle')
  for (const file of ['.private/a.md', 'a.local.md', 'AGENTS.md', 'run.sh', 'raw.json', 'exec.md'])
    write(join(dir, file), 'forbidden', file === 'exec.md' ? 0o755 : 0o644)
  write(join(dir, 'script.md'), '#!/bin/sh\nforbidden')
  write(join(dir, 'script-bom.txt'), '\uFEFF#!/bin/sh\nforbidden')
  write(join(dir, 'nul.md'), 'forbidden\0')
  write(join(dir, 'bad.txt'), Buffer.from([0xff, 1, ...Buffer.from('forbidden')]))
  const link1 = f.plugin('broken'),
    link2 = f.plugin('broken-two')
  for (const link of [link1, link2]) write(join(link, 'guide.md'), 'forbidden')
  const rows = await f.save()
  const secret = join(f.base, 'outside.txt')
  write(secret, 'forbidden')
  for (const { name, id } of rows.filter((x) => x.name.startsWith('broken'))) {
    const target = join(f.location({ id }), 'guide.md')
    fs.unlinkSync(target)
    if (name === 'broken') fs.symlinkSync(secret, target)
    else fs.linkSync(secret, target)
  }
  const { search } = await f.searcher()
  const result = await search('needle')
  assert.equal(result.items[0].evidence[0].positions[0].offset, 8 * 1024 * 1024 - 6)
  assert.equal(result.issues.length, 4)
  assert.ok(!JSON.stringify(result).includes(f.home))
  assert.equal((await search('forbidden')).items.length, 0)
  write(
    join(f.location(rows.find((x) => x.name === 'safe')), 'exact.TxT'),
    'x'.repeat(8 * 1024 * 1024) + 'needle',
  )
  const over = await search('needle')
  assert.equal(over.items.length, 0)
  assert.ok(over.issues.some((s) => s.includes('8 MiB')))
})

test('U6/U8 · 同源和输入限制、一次性续页和更多位置、跨条件与失效版本', async (t) => {
  const f = snapshots(t)
  const dir = f.plugin('paged')
  write(join(dir, '00.md'), '片段\n'.repeat(16))
  for (let i = 0; i < 100; i++) write(join(dir, 'a' + i + '.txt'), '另一份片段')
  const [row] = await f.save()
  const { lookup, search, base } = await f.searcher()
  assert.equal((await lookup('片段', {}, 'https://example.invalid')).status, 403)
  for (const extra of [
    { query: '' },
    { query: ' '.repeat(4097) + 'x' },
    { query: 'x'.repeat(4097) },
    { query: Array.from({ length: 129 }, (_, i) => i).join(' ') },
    { source: 'other' },
    { path: 'file' },
    { root: f.home },
    { id: row.id },
    { token: 't' },
    { source: 'collection', category: 'x' },
    { category: 3 },
  ]) {
    assert.equal((await lookup('片段', extra)).status, 400)
  }
  assert.equal((await lookup('片段', { libraryId: 'bad' })).status, 409)
  const a = await search('片段')
  assert.ok(a.next)
  const more = a.items[0].evidence[0].more
  assert.equal((await lookup('别的', { cursor: more })).status, 409)
  assert.equal((await lookup('片段', { cursor: more, source: 'collection' })).status, 409)
  const b = await search('片段', { cursor: a.next })
  const combined = mergeSnapshotHits(a.items, b.items)
  assert.equal(combined.length, 1)
  assert.equal(combined[0].evidence.length, 101)
  const c = await search('片段', { cursor: more })
  const doc = mergeSnapshotHits(combined, c.items)[0].evidence[0]
  assert.equal(doc.positions.length, 12)
  assert.equal((await lookup('片段', { cursor: more })).status, 409)
  assert.equal((await lookup('片段', { cursor: a.next })).status, 409)
  const payload = { id: row.id, stamp: a.items[0].stamp, path: '00.md' }
  assert.equal((await post(base, 'plugins/read', payload)).status, 200)
  assert.equal(
    (await post(base, 'plugins/read', { ...payload, path: '../notes.json' })).status,
    400,
  )
  f.api.notes({ id: row.id, revision: row.revision, note: '已变化', tags: [], category: '' })
  assert.equal((await lookup('片段', { cursor: doc.more })).status, 409)
  assert.equal((await post(base, 'plugins/read', payload)).status, 409)
  const restart = await search('片段')
  const now = Date.now()
  t.mock.method(Date, 'now', () => now + 601000)
  assert.equal((await lookup('片段', { cursor: restart.next })).status, 409)
})

test('U6 · 中止排队与在途检索，关闭服务释放剩余查询', async (t) => {
  const f = snapshots(t)
  story(f.plugin('slow'))
  await f.save()
  const service = snapshotSearch(f.root)
  const query = { libraryId: hash(f.root), source: 'plugins', query: '分镜' }
  const responses = Array.from({ length: 5 }, () => new EventEmitter())
  const pending = responses.map((r) => service.search(query, r))
  const statuses = Promise.allSettled(pending)
  responses[4].emit('close')
  responses[0].emit('close')
  service.close()
  const results = await statuses
  assert.ok(results.every((x) => x.status === 'rejected'))
  assert.match(results[4].reason.message, /取消/)
  assert.match(results[3].reason.message, /关闭/)
  await assert.rejects(service.search(query, new EventEmitter()), /关闭/)
})
