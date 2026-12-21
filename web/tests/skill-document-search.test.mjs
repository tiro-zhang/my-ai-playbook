import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fixture, fileList, post, write } from './transfer-fixture.mjs'
import { literalText, terms, matchCandidates } from '../shared/keywords.mjs'

const route = 'assets/skill-document-search'

async function sample(t) {
  const f = fixture(t)
  const dir = f.full('library', 'shot')
  const url = await f.listen()
  const refs = () =>
    f.db
      .list()
      .notes.filter((n) => n.path.startsWith('skills/'))
      .map(({ path, revision }) => ({ path, revision }))
  async function search(query, cursor, items = refs()) {
    const res = await post(url, route, { query, items, cursor })
    const body = await res.json()
    assert.equal(res.status, 200, JSON.stringify(body).slice(0, 400))
    return body
  }
  return { ...f, url, dir, refs, search }
}

test('D1/D5 · 同源、正式入口和只读范围，列库不读取附件', async (t) => {
  const { base, dir, refs, url, search, pack } = await sample(t)
  write(join(dir, 'a/g.md'), '公开命中')
  write(join(pack('codex', 'external'), 'x.md'), '外部命中')
  const before = fileList(base)
  const reads = [],
    read = fs.readFileSync
  const mock = t.mock.method(fs, 'readFileSync', (p, ...args) => {
    reads.push(p)
    return read(p, ...args)
  })
  const items = refs()
  mock.mock.restore()
  assert.deepEqual(
    reads.filter((p) => typeof p === 'string' && p.startsWith(dir + '/')),
    [join(dir, 'SKILL.md')],
  )
  const req = { query: '命中', items }
  assert.equal((await post(url, route, req, 'https://example.invalid')).status, 403)
  for (const payload of [
    { ...req, items: [] },
    { ...req, items: items.concat(items) },
    { ...req, file: 'g.md' },
    { ...req, query: ' ' },
    ...[
      '/.private',
      '../skills/shot/SKILL.md',
      'skills/shot/other.md',
      'inbox/a.md',
      'rules/a.md',
      '.playbook/drafts/x.md',
      '.playbook/trash/x.md',
      '.playbook/collection/shot/SKILL.md',
      '.codex/skills/shot/SKILL.md',
      'skills/shot/evals/fixtures/mock/SKILL.md',
      'skills/SHOT/SKILL.md',
      'skills/../SKILL.md',
    ].map((path) => ({ ...req, items: [{ ...items[0], path }] })),
  ])
    assert.equal((await post(url, route, payload)).status, 400)
  const bad = await search('命中', undefined, [{ ...items[0], revision: '来自另一资料库' }])
  assert.equal(bad.documents.length, 0)
  assert.equal(bad.issues.length, 1)
  const result = await search('命中')
  assert.deepEqual(
    result.documents.map((x) => x.file),
    ['a/g.md'],
  )
  assert.ok(!JSON.stringify(result).includes(base))
  assert.deepEqual(fileList(base), before)
})

test('D2 · 入口和一份文档共同满足多词，全路径去重，标题优先且保留收件箱', async (t) => {
  const { root, dir, db, pack, search } = await sample(t)
  const side = pack('library', 'side', '# 第二份\n\n视频')
  write(join(root, 'rules/示例.md'), '# 运镜规则')
  write(join(root, 'inbox/待办.md'), '# 记一条\n\n运镜')
  const path = 'skills/shot/SKILL.md'
  fs.appendFileSync(join(root, path), '\n\n视频 运镜\n')
  write(join(dir, 'guide.md'), '运镜 C++ {{镜头}}')
  write(join(dir, 'evals/fixtures/mock/SKILL.md'), '运镜')
  write(join(side, 'guide.md'), 'C++')
  write(join(side, 'b.txt'), '{{镜头}}')
  async function lookup(query) {
    const page = await search(query)
    return matchCandidates(db.list().notes, { page: 'home', query }, [], page.documents)
  }
  const joint = await lookup('视频  c++ {{镜头}}')
  assert.deepEqual(
    joint.results.map((n) => n.path),
    [path],
  )
  assert.deepEqual(
    joint.hits.get(path).map((d) => d.file),
    ['guide.md'],
  )
  const { results, hits } = await lookup('运镜')
  assert.equal(results[0].path, 'rules/示例.md')
  assert.deepEqual(
    results
      .slice(1)
      .map((n) => n.path)
      .sort(),
    ['inbox/待办.md', path],
  )
  assert.deepEqual(
    hits.get(path).map((d) => d.file),
    ['evals/fixtures/mock/SKILL.md', 'guide.md'],
  )
})

test('D2/D3 · 区分同名路径、重复章节及仅路径命中，大小写和特殊字符保留原始位置', async (t) => {
  const { dir, search } = await sample(t)
  const text =
    '\uFEFF---\r\nkey: 不参与检索\r\n---\r\n序言\r\n## 检查\r\nİ C++\r\n\r\n## 检查\r\n{{镜头}} 原样 <mark>举例</mark>\r\n'
  write(join(dir, 'a/guide.md'), text)
  write(join(dir, 'b/guide.md'), '仅一词 C++')
  const query = '视频  C++ {{镜头}} c++'
  assert.deepEqual(terms(query), ['视频', 'c++', '{{镜头}}'])
  const {
    documents: [a, b],
  } = await search(query)
  assert.equal(a.file, 'a/guide.md')
  assert.deepEqual(a.matched, [1, 2])
  assert.deepEqual(b.matched, [1])
  assert.deepEqual(
    a.positions.map((p) => p.section),
    ['检查', '检查'],
  )
  assert.deepEqual(
    a.positions.map((p) => p.line),
    [6, 9],
  )
  assert.deepEqual(
    a.positions.map((p) => text.slice(p.offset, p.offset + p.length)),
    ['C++', '{{镜头}}'],
  )
  assert.ok(a.positions[1].snippet.includes('<mark>'))
  assert.deepEqual(literalText('İABC').next(['abc']), { start: 1, end: 4 })
  const paths = await search('GUIDE.MD')
  assert.equal(paths.documents.length, 2)
  assert.ok(paths.documents.every((x) => x.positions[0].line === 0 && !x.positions[0].snippet))
  assert.equal((await search('不参与检索')).documents.length, 0)
  assert.equal((await search('虚构示例')).documents[0].file, 'evals/fixtures/mock/SKILL.md')
})

test('D3 · 片段边缘不截断下一个词，原文行号支持 CR 和折叠后扩展的字符', async (t) => {
  const { dir, search } = await sample(t)
  const line = '第一处' + 'a'.repeat(51) + '{{镜头}}'
  write(join(dir, 'window.txt'), '序言\r' + line + '\rİ 另一个例子')
  const {
    documents: [doc],
  } = await search('第一处 {{镜头}} 另一个例子')
  assert.deepEqual(
    doc.positions.map((p) => p.line),
    [2, 2, 3],
  )
  assert.ok(doc.positions[1].snippet.includes('{{镜头}}'))
  assert.equal(doc.positions[2].snippet, 'İ 另一个例子')
  assert.deepEqual(literalText('İx').next(['\u0307']), { start: 0, end: 1 })
})

test('D5 · 文档类型、二进制、私有路径、1 MiB 和 8 MiB 上限与 V2 读取一致', async (t) => {
  const { dir, url, refs, search } = await sample(t)
  for (const file of [
    '.local.md',
    'a/private.LOCAL.MD',
    '.hidden.txt',
    '.nested/a.md',
    'AGENTS.md',
    'claude.md',
    'config.json',
    'script.sh',
    'img.svg',
    'settings.yaml',
    'code.js',
    'sub/.secrets/a.md',
  ])
    write(join(dir, file), '秘密标记')
  write(join(dir, 'execute.md'), '秘密标记', 0o755)
  write(join(dir, 'script.txt'), '#!/bin/bash\n秘密标记')
  write(join(dir, 'script-bom.md'), '\uFEFF#!/bin/bash\n秘密标记')
  write(join(dir, 'binary.txt'), '秘密标记\0\u0001')
  write(join(dir, 'broken.md'), Buffer.of(255, 240, 1))
  const sizes = [2 ** 20, 2 ** 20 + 1, 8 * 2 ** 20, 8 * 2 ** 20 + 1]
  const files = ['a.Md', 'b.MARKDOWN', 'c.TxT', 'd.md']
  for (const [i, file] of files.entries()) {
    const bytes = Buffer.alloc(sizes[i], 65)
    bytes.write('界限标记', sizes[i] - 12)
    write(join(dir, file), bytes)
  }
  const out = await search('秘密标记 界限标记')
  assert.deepEqual(
    out.documents.map((d) => d.file),
    files.slice(0, 3),
  )
  assert.equal(out.issues.length, 3)
  assert.match(JSON.stringify(out.issues), /8 MiB/)
  assert.ok(!JSON.stringify(out).includes('秘密标记'))
  assert.ok(JSON.stringify(out).length < 6000)
  const ref = refs()[0]
  const { packageVersion } = await (await post(url, 'assets/files', ref)).json()
  for (const [i, doc] of out.documents.entries()) {
    const r = await post(url, 'assets/skill-file', {
      ...ref,
      packageVersion,
      file: doc.file,
      documentVersion: doc.documentVersion,
    })
    assert.ok(r.ok)
    const read = await r.json()
    assert.equal(read.markdown, i === 0)
    assert.equal(read.text.slice(doc.positions[0].offset), '界限标记')
  }
})

test('D5/D6 · 异常普通文件、目录替换和包外链接受阻，其他包仍可命中', async (t) => {
  const { base, dir, pack, search } = await sample(t)
  const other = pack('library', 'fine')
  write(join(other, 'ok.md'), '可读命中')
  write(join(dir, 'valid.md'), '不能返回的命中')
  const privateFile = join(base, 'private.md')
  write(privateFile, '库外命中')
  const bad = join(dir, 'linked.md')
  for (const create of [
    () => fs.symlinkSync(privateFile, bad),
    () => fs.linkSync(privateFile, bad),
    () => execFileSync('mkfifo', [bad]),
    () => fs.symlinkSync(base, bad),
  ]) {
    create()
    const out = await search('命中')
    assert.deepEqual(
      out.documents.map((d) => d.file),
      ['ok.md'],
    )
    assert.equal(out.issues.length, 1)
    assert.ok(!JSON.stringify(out).includes('库外命中'))
    fs.unlinkSync(bad)
  }
})

test('D6 · 入口未变也需核对文档版本，替换、删除及清单后修改失败且不破坏旧请求', async (t) => {
  const { dir, base, url, refs, search } = await sample(t)
  const file = 'doc.txt',
    target = join(dir, file)
  write(target, '原文标记')
  const ref = refs()[0]
  const pin = async () => ({
    ...ref,
    file,
    packageVersion: (await (await post(url, 'assets/files', ref)).json()).packageVersion,
  })
  const { documentVersion } = (await search('原文标记')).documents[0]
  const original = await pin()
  const read = (payload) => post(url, 'assets/skill-file', payload)
  assert.ok((await read({ ...original, documentVersion })).ok)
  write(target, '改后标记')
  assert.equal((await read({ ...original, documentVersion })).status, 409)
  assert.equal((await read({ ...(await pin()), documentVersion })).status, 409)
  assert.ok((await read(await pin())).ok)
  assert.equal((await search('原文标记')).documents.length, 0)
  fs.unlinkSync(target)
  assert.equal((await read({ ...(await pin()), documentVersion })).status, 409)
  assert.equal((await read(await pin())).status, 400)
  write(target, '原文标记')
  const key = (await search('原文标记')).documents[0].documentVersion
  const old = join(base, 'old')
  fs.renameSync(dir, old)
  fs.cpSync(old, dir, { recursive: true })
  assert.equal((await read({ ...(await pin()), documentVersion: key })).status, 409)
  fs.renameSync(dir, join(base, 'gone'))
  assert.equal((await search('标记', undefined, [ref])).issues.length, 1)
})

test('D3/D6 · 跨页文档、按需展开及游标范围，续查不重不漏或偷换版本', async (t) => {
  const { dir, search, url, refs } = await sample(t)
  for (let i = 0; i < 70; i++) write(join(dir, 'match-' + i + '.md'), '逐份命中 ' + i)
  const dense = Array.from({ length: 16 }, (_, i) => '命中段落 ' + i).join('\n')
  write(join(dir, 'a.txt'), dense)
  const query = '命中',
    items = refs()
  let page = await search(query)
  const denseDoc = page.documents.find((d) => d.file === 'a.txt')
  assert.ok(denseDoc.more && page.next)
  const first = page.next
  const lines = denseDoc.positions.map((x) => x.line)
  let more = denseDoc.more
  while (more) {
    const result = await search(query, more)
    assert.equal(result.documents.length, 1)
    lines.push(...result.documents[0].positions.map((p) => p.line))
    more = result.documents[0].more
  }
  assert.deepEqual(
    lines,
    Array.from({ length: 16 }, (_, i) => i + 1),
  )
  const files = page.documents.map((x) => x.file)
  assert.equal((await post(url, route, { items, query: 'other', cursor: first })).status, 409)
  while (page.next) {
    page = await search(query, page.next)
    files.push(...page.documents.map((x) => x.file))
  }
  assert.equal(files.length, 71)
  assert.equal(new Set(files).size, 71)
  assert.equal((await post(url, route, { items, query, cursor: first })).status, 409)
  const stale = await search(query)
  write(join(dir, 'a.txt'), '已变化')
  for (const cursor of [stale.next, stale.documents[0].more]) {
    assert.equal((await post(url, route, { items, query, cursor })).status, 409)
  }
  const old = await search(query)
  const now = Date.now
  const mock = t.mock.method(Date, 'now', () => now() + 11 * 60000)
  assert.equal((await post(url, route, { items, query, cursor: old.next })).status, 409)
  mock.mock.restore()
})
