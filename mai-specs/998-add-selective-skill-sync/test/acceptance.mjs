// Independent acceptance using the built UI, a loopback service and disposable data only.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import { app } from '../../../web/server/main.mjs'

const dir = () => fs.realpathSync(fs.mkdtempSync(join(tmpdir(), 'accept-998-')))
const tmp = dir()
const screenshots = process.env.QA_OUT || dir()
fs.mkdirSync(screenshots, { recursive: true })
console.log('Evidence folder', screenshots)
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
const read = (path) => fs.readFileSync(path, 'utf8')
function write(path, bytes, mode = 0o644) {
  fs.mkdirSync(dirname(path), { recursive: true })
  fs.writeFileSync(path, bytes, { mode })
}
const blank = (path) => fs.mkdirSync(path, { recursive: true })
function listing(path, times = false) {
  const result = {}
  const visit = (name) => {
    const full = join(path, name)
    const stat = fs.lstatSync(full)
    if (stat.isDirectory()) {
      result[name] = 'dir'
      for (const kid of fs.readdirSync(full)) visit(join(name, kid))
    } else if (stat.isFile()) {
      result[name] = [
        sha(fs.readFileSync(full)),
        stat.mode & 0o111,
        stat.size,
        ...(times ? [stat.mtimeMs] : []),
      ]
    } else if (stat.isSymbolicLink()) result[name] = ['link', fs.readlinkSync(full)]
    else throw Error('Unexpected type in fixture')
  }
  if (!fs.existsSync(path)) return null
  visit('')
  return result
}
function equalFiles(a, b) {
  assert.deepEqual(listing(a), listing(b))
}
const fullName = 'references/' + 'very-long-file-'.repeat(7) + 'note.md'
const body = (n, version = 'one') =>
  '# ' +
  n +
  '\n\n版本 ' +
  version +
  '\n\n[同包引用](references/sample.md)\n\n```html\n<!-- playbook:v1 {"tags":["示例"]} -->\n```\n\n待验证 · 最近验证\n'
function pack(root, n, version = 'one', full = false) {
  const d = join(root, n)
  const header = '---\nname: "' + n + '"\ndescription: >-\n  提取记录\n  整理要点\nextra: [red, blue]\n---\n'
  write(join(d, 'SKILL.md'), header + body(n, version))
  if (full) {
    write(join(d, 'scripts/run.sh'), '#!/bin/sh\ntouch "' + join(tmp, 'ran') + '"\n', 0o755)
    write(join(d, 'scripts/off.sh'), '# fixture\n')
    write(join(d, 'agents/openai.yaml'), 'hello: world\n')
    write(join(d, 'assets/img.bin'), Buffer.from([0, 2, 255, 7]))
    write(join(d, 'references/sample.md'), '示例')
    write(join(d, fullName), '示例')
    write(join(d, '.dot'), 'x')
    write(join(d, 'evals/examples/a/SKILL.md'), 'nested')
    write(join(d, 'evals/examples/b/SKILL.md'), 'nested')
    blank(join(d, 'empty'))
  }
  return d
}
let browser
before(async () => {
  const h = join(tmp, 'browser-home')
  blank(h)
  browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--disable-gpu'],
    env: { ...process.env, HOME: h },
  })
  console.log('Chrome', browser.version(), process.version)
})
after(async () => {
  await browser?.close()
  fs.rmSync(tmp, { recursive: true, force: true })
})
const button = (p, name) => p.getByRole('button', { name, exact: typeof name === 'string' })
const box = (p, name) => p.getByRole('checkbox', { name, exact: typeof name === 'string' })
const click = (p, name) => button(p, name).click()
const dlg = (p) => p.locator('dialog[open]').last()
const check = async (p, name) => {
  const x = box(p, name)
  if (!(await x.isChecked())) await x.click()
  await p.getByRole('checkbox', { name, exact: typeof name === 'string', checked: true }).waitFor()
}
const label = (n, r = 'Codex 用户目录') => '选择 ' + n + ' · ' + r
const row = (p, n) => p.locator('.package-row').filter({ hasText: n })
const record = (p, n) =>
  p.locator('.review-item').filter({ has: p.getByRole('heading', { name: n, exact: true }) })
const entry = (p, n) => p.locator('.result-set .entry').filter({ hasText: n }).first()
const wait = (loc, txt) =>
  loc
    .getByText(txt, { exact: typeof txt === 'string' })
    .first()
    .waitFor()
const closed = (p) => p.locator('dialog[open]').waitFor({ state: 'hidden' })
const close = async (p) => {
  await click(dlg(p), '关闭')
  await closed(p)
}
const ready = async (p) => {
  await button(p, '扫描本机 Skill').waitFor()
}
const dialogText = (p) => dlg(p).innerText()
const shot = async (p, name) => {
  // Let Chrome's tap highlight fade before capturing the newly opened dialog.
  if (name.startsWith('14-touch-')) await new Promise((resolve) => setTimeout(resolve, 250))
  await p.screenshot({ path: join(screenshots, name + '.png'), animations: 'disabled' })
  const oversized = await p.evaluate(() =>
    [
      ...document.querySelectorAll(
        'html,dialog[open],.manage-panel,.manage-body,.manage-footer,.route-line,.pack-browser,.outcome-list',
      ),
    ]
      .filter((e) => e.scrollWidth > e.clientWidth + 2)
      .map((e) => [e.tagName, e.className, e.scrollWidth - e.clientWidth]),
  )
  assert.deepEqual(oversized, [], name + ' overflow ' + JSON.stringify(oversized))
}
const incoming = (...names) => ({
  direction: 'import',
  items: names.map((name) => ({ root: 'codex', name })),
})
const outgoing = (...names) => ({
  direction: 'export',
  target: 'agents',
  items: names.map((name) => ({ root: 'library', name })),
})
const remove = (...paths) => ({ action: 'trash', paths })
const restore = (id) => ({ action: 'restore', id })
const purge = (id) => ({ action: 'purge', id })
async function env(t, mobile = false) {
  const base = dir(),
    root = join(base, 'book'),
    home = join(base, 'home')
  const C = join(home, '.codex/skills'),
    A = join(home, '.agents/skills'),
    K = join(root, 'skills'),
    P = join(root, '.agents/skills')
  for (const x of [C, A, K, P]) {
    blank(x)
    assert(fs.realpathSync(x).startsWith(base + '/'))
  }
  fs.cpSync(new URL('../../../templates', import.meta.url), join(root, 'templates'), { recursive: true })
  const errors = [],
    blocked = [],
    pages = [],
    requests = []
  const context = await browser.newContext({
    viewport: mobile ? { width: 375, height: 812 } : { width: 1440, height: 980 },
    hasTouch: mobile,
    isMobile: mobile,
    reducedMotion: 'reduce',
  })
  let url, service
  async function restart(factory = app) {
    if (service) await new Promise((resolve) => service.close(resolve))
    service = factory(root, { home })
    await new Promise((resolve, reject) => service.on('error', reject).listen(0, '127.0.0.1', resolve))
    url = 'http://127.0.0.1:' + service.address().port
  }
  await restart()
  await context.route('**/*', (route) => {
    if (
      route
        .request()
        .url()
        .startsWith(url + '/')
    )
      return route.continue()
    blocked.push(route.request().url())
    return route.abort()
  })
  await context.addInitScript(() =>
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (x) => {
          window.testCopy = x
        },
      },
    }),
  )
  async function open(key = 'all') {
    const p = await context.newPage()
    pages.push(p)
    p.on('pageerror', (err) => errors.push(err.message))
    p.on('request', (req) => requests.push(req.url()))
    p.setDefaultTimeout(6000)
    await p.goto(url + '/#' + key)
    if (key === 'all') await ready(p)
    return p
  }
  const post = (route, data, origin = url) =>
    fetch(url + '/api/' + route, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify(data),
    })
  async function api(route, payload) {
    const r = payload === undefined ? await fetch(url + '/api/' + route) : await post(route, payload)
    const v = await r.json()
    assert.ok(r.ok, route + ' ' + r.status + ' ' + JSON.stringify(v))
    return v
  }
  async function apply(channel, payload) {
    const { token } = await api(channel + '/preview', payload)
    return (await api(channel + '/commit', { token })).results
  }
  const move = async (...paths) => {
    const result = await apply('assets', remove(...paths))
    assert.deepEqual(
      result.map((x) => x.status),
      paths.map(() => 'trashed'),
    )
  }
  const trash = async () => (await api('assets/trash', {})).items
  const lib = () => api('library')
  t.after(async () => {
    try {
      if (t.passed === false)
        for (const p of pages.filter((p) => !p.isClosed())) {
          if (p === pages.at(-1)) console.log((await p.locator('body').innerText()).slice(-650))
          await p.screenshot({
            path: join(screenshots, 'failure-' + t.name.slice(0, 5) + '-' + pages.indexOf(p) + '.png'),
          })
        }
      assert.deepEqual(errors, [])
      assert.deepEqual(blocked, [])
      assert.ok(!fs.existsSync(join(tmp, 'ran')), 'fixture script ran')
    } finally {
      await context.close()
      await new Promise((resolve) => service.close(resolve))
      fs.rmSync(base, { recursive: true, force: true })
    }
  })
  return { root, home, base, C, A, K, P, open, api, post, apply, move, trash, lib, restart, requests }
}
async function panel(p, importing = true) {
  await click(p, importing ? '扫描本机 Skill' : '同步到 Codex')
  await dlg(p).locator('.pack-tabs').waitFor()
}
async function preview(p, importing = true) {
  await click(dlg(p), importing ? '预览收录' : '预览同步')
  await dlg(p).locator('.review-item').first().waitFor()
}
async function commit(p, match, expected, done = true) {
  await click(dlg(p), match)
  await dlg(p).locator('.outcome-list').waitFor()
  assert.match(await dialogText(p), expected)
  if (done) {
    await click(dlg(p), '完成')
    await closed(p)
  }
}
async function batch(p, ...names) {
  if (await button(p, '批量选择').count()) await click(p, '批量选择')
  for (const n of names) await check(p, '选择「' + n + '」')
  await click(p, '删除所选')
  await button(dlg(p), '确认移入回收站').waitFor()
}
async function bin(p, n) {
  await click(p, '回收站')
  if (n) await record(p, n).first().waitFor()
}

test('TC-01 read-only scan and choice of roots', async (t) => {
  const { C, A, P, K, home, base, open, requests, lib } = await env(t)
  const main = pack(C, 'alpha', 'one', true)
  pack(A, 'beta')
  pack(P, 'gamma')
  pack(join(C, '.system'), 'system-sample')
  pack(join(home, '.codex/plugins/cache'), 'plugin-sample')
  const pristine = listing(base, true)
  const p = await open()
  const d = dlg(p)
  await p.evaluate(() => dispatchEvent(new Event('focus')))
  assert(!requests.some((s) => s.includes('skill-sync')))
  await panel(p)
  assert.equal(await d.locator('.package-row').count(), 2)
  assert.equal(await row(p, 'alpha').count(), 1)
  const data = listing(main)
  const files = Object.values(data).filter(Array.isArray)
  const size = files.reduce((a, x) => a + x[2], 0)
  assert.match(await row(p, 'alpha').innerText(), new RegExp(files.length + ' 个文件 · ' + size + ' B'))
  await click(d, '查看 alpha 的文件树')
  await wait(d.locator('.tree-aside'), /目录预览/)
  const filesVisible = await d
    .locator('.tree-aside [title]')
    .evaluateAll((items) => items.map((i) => i.title))
  for (const f of Object.keys(data).filter(Boolean)) assert(filesVisible.includes(f), f)
  await shot(p, '01-scan')
  await check(d, label('alpha'))
  await preview(p)
  await click(d, '返回选择')
  await click(d, '取消')
  await closed(p)
  assert.deepEqual(listing(base, true), pristine)
  await panel(p)
  await check(d, /项目目录/)
  await click(d, '重新扫描')
  await row(p, 'gamma').waitFor()
  assert.equal(await d.locator('.package-row').count(), 3)
  assert.deepEqual(listing(base, true), pristine)
  fs.renameSync(P, P + '-absent')
  await click(d, '重新扫描')
  await d.locator('.file-warning').waitFor()
  assert.match(await dialogText(p), /\.agents\/skills\/.*不存在/)
  assert.equal(fs.existsSync(P), false)
  await row(p, 'alpha').waitFor()
  fs.renameSync(P + '-absent', P)
  fs.chmodSync(P, 0)
  try {
    await click(d, '重新扫描')
    await wait(d, /\.agents\/skills\/.*权限/)
    assert.equal(await d.locator('.package-row').count(), 2)
  } finally {
    fs.chmodSync(P, 0o755)
  }
  await close(p)
  assert.deepEqual((await lib()).notes, [])
  assert.deepEqual(fs.readdirSync(K), [])
})
test('TC-02 filtering, blocked items, conflicting sources and hidden selections', async (t) => {
  const { C, A, K, open } = await env(t)
  pack(C, 'shared')
  pack(A, 'shared')
  pack(C, 'match')
  pack(K, 'match')
  pack(C, 'photo', 'one', true)
  write(join(pack(K, 'photo', 'one', true), 'assets/img.bin'), Buffer.from([0, 1, 255, 7]))
  write(join(C, 'missing-desc/SKILL.md'), '---\nname: missing-desc\n---\n# 无描述\n')
  write(join(C, 'wrong/SKILL.md'), '---\nname: not-same\n---\n# 名称不匹配\n')
  write(join(C, 'invalid/SKILL.md'), 'invalid')
  const unreadable = join(pack(A, 'locked'), 'resource')
  write(unreadable, 'x', 0)
  const p = await open(),
    d = dlg(p)
  await panel(p)
  try {
    assert(await button(d, '预览收录').isDisabled())
    for (const [n, txt] of [
      ['match', '已收录'],
      ['photo', '存在差异'],
      ['missing-desc', '未填写'],
    ])
      assert((await row(p, n).innerText()).includes(txt))
    for (const name of ['locked', 'wrong', 'invalid']) {
      assert(await row(p, name).getByRole('checkbox').isDisabled())
      assert((await row(p, name).locator('p').innerText()).length > 0)
    }
    await click(d, /^未收录/)
    assert.equal(await d.locator('.package-row').count(), 3)
    await check(d, label('shared'))
    await check(d, label('shared', '通用用户目录'))
    assert(await button(d, '预览收录').isDisabled())
    await wait(d, /有多个来源/)
    await click(d, /^已收录/)
    assert.equal(await d.locator('.package-row').count(), 1)
    await click(d, /^已选 2 项/)
    assert.equal(await d.locator('.package-row').count(), 2)
    await box(d, label('shared')).click()
    assert.equal(await box(d, label('shared')).count(), 0)
    await click(d, /^存在差异/)
    await check(d, label('photo'))
    await preview(p)
    assert.equal(await d.locator('.review-item').count(), 2)
    await click(d, '返回选择')
    await click(d, '重新扫描')
    await button(d, /^已选 0 项/).waitFor()
    assert(await button(d, '预览收录').isDisabled())
  } finally {
    fs.chmodSync(unreadable, 0o644)
  }
})

test('TC-03/04 two selected imports, editing and re-export to another user directory', async (t) => {
  const { C, A, P, K, root, open, lib } = await env(t)
  const pkg = pack(C, 'review-notes', 'one', true)
  pack(C, 'daily-plan')
  pack(C, 'other-choice')
  pack(K, 'prior')
  pack(C, 'prior')
  write(join(C, 'prior/agents/openai.yaml'), 'type: config')
  write(join(K, 'manual/SKILL.md'), '---\nname: manual\n---\n# 手写技能\n')
  write(join(root, 'sop/keep.md'), '# 留存样例')
  const sources = [C, A, P, join(root, 'sop')]
  const baseline = sources.map((x) => listing(x, true))
  const p = await open(),
    d = dlg(p),
    reader = p.locator('.reading')
  await click(p, '收藏「prior」')
  await button(p, '取消收藏「prior」').waitFor()
  await panel(p)
  await check(d, label('review-notes'))
  await check(d, label('daily-plan'))
  await preview(p)
  assert.equal(await d.locator('.review-item').count(), 2)
  assert.match(await dialogText(p), /skills\/review-notes\//)
  await commit(p, '确认收录 2 项', /已新增/)
  assert.deepEqual(fs.readdirSync(K).sort(), ['daily-plan', 'manual', 'prior', 'review-notes'])
  equalFiles(pkg, join(K, 'review-notes'))
  equalFiles(join(C, 'daily-plan'), join(K, 'daily-plan'))
  assert.equal((await lib()).notes.length, 5)
  await wait(p.locator('[data-path="skills/review-notes/SKILL.md"]'), '提取记录 整理要点')
  // The replacement below changes only the package resources, not its entry text.
  const oldEntry = 'skills/prior/SKILL.md'
  const original = (await lib()).notes.find((n) => n.path === oldEntry)
  const editor = await open(address(oldEntry))
  await click(editor.locator('.reading'), '编辑')
  const draft = dlg(editor).getByLabel('正文', { exact: true })
  await draft.fill((await draft.inputValue()) + '\n资源更新之前的输入')
  await wait(dlg(editor), '草稿已暂存')
  await p.bringToFront()
  await panel(p)
  await check(d, label('prior'))
  await preview(p)
  await wait(d, 'agents/openai.yaml')
  await check(d, /允许覆盖「prior」/)
  await commit(p, /^确认收录 1 项/, /已覆盖/)
  assert.deepEqual((await lib()).favorites, ['skills/prior/SKILL.md'])
  assert.equal((await lib()).notes.length, 5)
  equalFiles(join(K, 'prior'), join(C, 'prior'))
  const current = (await lib()).notes.find((n) => n.path === oldEntry)
  assert.equal(current.created, original.created)
  await editor.bringToFront()
  await click(dlg(editor), '保存')
  await wait(dlg(editor), /版本冲突|文件已被修改/)
  assert.match(await draft.inputValue(), /资源更新之前的输入/)
  equalFiles(join(K, 'prior'), join(C, 'prior'))
  await editor.close()
  await p.bringToFront()
  assert.deepEqual(
    sources.map((x) => listing(x, true)),
    baseline,
  )
  await p.getByLabel('当前列表内搜索', { exact: true }).fill('daily-plan')
  await entry(p, 'daily-plan').click()
  await click(reader, '查看完整目录')
  await wait(d, /1 个文件/)
  await close(p)
  await click(reader, '返回列表')
  await p.getByLabel('当前列表内搜索', { exact: true }).fill('review-notes')
  await entry(p, 'review-notes').click()
  await click(reader, '查看完整目录')
  await wait(d, /10 个文件/)
  const files = await d.locator('[title]').evaluateAll((x) => x.map((k) => k.title))
  assert(files.includes('scripts/run.sh') && files.includes('empty'))
  await close(p)
  await click(reader, '加入收藏')
  await button(reader, '取消收藏').waitFor()
  await click(reader, '编辑')
  const field = d.getByLabel('标签', { exact: true })
  await field.fill('内部标签')
  await field.press('Enter')
  await d.getByLabel('验证状态', { exact: true }).selectOption({ label: '需复查' })
  await click(d, '保存')
  await closed(p)
  await click(reader, '返回列表')
  const main = join(K, 'review-notes/SKILL.md')
  assert.match(read(main), /内部标签/)
  assert.match(read(main), /playbook-status: 需复查/)
  await panel(p)
  assert.match(await row(p, 'review-notes').innerText(), /已收录/)
  await close(p)
  pack(C, 'review-notes', 'two')
  await panel(p)
  await check(d, label('review-notes'))
  await preview(p)
  await check(d, /允许覆盖「review-notes」/)
  await commit(p, /^确认收录 1 项/, /已覆盖/)
  assert.match(read(main), /内部标签/)
  assert.match(read(main), /playbook-status: 需复查/)
  assert.match(read(main), /版本 two/)
  const tagLookup = p.getByLabel('当前列表内搜索', { exact: true })
  await tagLookup.fill('内部标签')
  await entry(p, 'review-notes').waitFor()
  await p.locator('[data-path="skills/daily-plan/SKILL.md"]').waitFor({ state: 'hidden' })
  await tagLookup.fill('')
  await entry(p, 'daily-plan').waitFor()
  const keep = listing(K, true)
  const expected = listing(pkg)
  pack(C, 'review-notes', 'three')
  pack(A, 'review-notes', 'stale')
  const cOld = listing(C, true)
  await panel(p, false)
  assert.equal(await d.getByLabel('写入目标').inputValue(), 'codex')
  await check(d, label('review-notes', '资产库'))
  await check(d, label('manual', '资产库'))
  await preview(p, false)
  await check(d, /允许覆盖「review-notes」/)
  await button(d, /^确认同步 2 项/).waitFor()
  await click(d, '返回选择')
  await d.getByLabel('写入目标').selectOption('agents')
  await button(d, /^已选 2 项/).waitFor()
  await preview(p, false)
  assert.match(await dialogText(p), /\.agents\/skills\/manual\//)
  assert(!(await box(d, /允许覆盖「review-notes」/).isChecked()))
  await check(d, /允许覆盖「review-notes」/)
  await shot(p, '04-before-export')
  await commit(p, /^确认同步 2 项/, /已覆盖/, false)
  assert.doesNotMatch(await dialogText(p), /已安装|已加载|已运行|已验证/)
  await click(d, '完成')
  assert.deepEqual(listing(C, true), cOld)
  assert.deepEqual(listing(K, true), keep)
  assert.deepEqual(listing(join(A, 'review-notes')), expected)
  equalFiles(join(K, 'manual'), join(A, 'manual'))
  await panel(p)
  assert.match(await row(p, 'review-notes').filter({ hasText: '通用用户目录' }).innerText(), /已收录/)
})

for (const direction of ['import', 'export'])
  test('TC-05 mixed ' + direction + ' with stale scripts, changed permissions and binary data', async (t) => {
    const { K, C, open, base } = await env(t)
    const isImport = direction === 'import'
    const [from, to] = isImport ? [C, K] : [K, C]
    const names = ['fresh', 'same', 'private-only', 'permission']
    for (const name of names) {
      pack(from, name, 'one', true)
      if (name !== 'fresh') pack(to, name, 'one', true)
    }
    write(join(to, 'private-only/scripts/local.sh'), '#! not a script\n')
    write(join(to, 'private-only/assets/img.bin'), Buffer.from([0, 2, 199, 7, 0]))
    write(join(to, 'private-only/references/sample.md'), '旧文本')
    fs.chmodSync(join(to, 'permission/scripts/run.sh'), 0o644)
    const initial = listing(base, true),
      before = listing(from, true)
    const unchanged = listing(join(to, 'same'), true),
      permission = listing(join(to, 'permission'), true)
    const p = await open(),
      d = dlg(p)
    const nameOnList = (n) => label(n, isImport ? 'Codex 用户目录' : '资产库')
    async function select(all) {
      await panel(p, isImport)
      for (const n of all) await check(d, nameOnList(n))
      await preview(p, isImport)
    }
    await select(names)
    const changes = record(p, 'private-only')
    assert.match(await changes.innerText(), /覆盖后移除/)
    for (const v of ['scripts/local.sh', 'assets/img.bin', 'references/sample.md']) {
      const change = changes.locator('.diff-line').filter({ hasText: v })
      await change.locator('summary').click()
      await change.locator('.diff-contents').waitFor()
      const text = await change.innerText()
      if (v.endsWith('bin')) {
        assert.match(text, /二进制文件/)
        assert.match(text, /5 B/)
        assert.match(text, /4 B/)
        assert.ok(text.includes(sha(fs.readFileSync(join(to, 'private-only', v)))))
      } else if (v.endsWith('md')) {
        assert.match(text, /旧文本/)
        assert.match(text, /示例/)
      } else assert.match(text, /not a script/)
    }
    assert.equal(await d.locator('.overwrite input:checked').count(), 0)
    assert.match(await record(p, 'permission').innerText(), /权限变化/)
    await close(p)
    assert.deepEqual(listing(base, true), initial)
    await select(names)
    await check(d, /允许覆盖「private-only」/)
    await commit(p, /^确认(收录|同步) 2 项/, /已新增/, false)
    const results = await dialogText(p)
    assert.match(results, /已覆盖/)
    assert.equal(results.match(/已跳过/g).length, 2)
    await click(d, '完成')
    equalFiles(join(from, 'private-only'), join(to, 'private-only'))
    equalFiles(join(from, 'fresh'), join(to, 'fresh'))
    assert.deepEqual(listing(join(to, 'same'), true), unchanged)
    assert.deepEqual(listing(join(to, 'permission'), true), permission)
    await select(['permission'])
    await check(d, /允许覆盖「permission」/)
    await commit(p, /^确认(收录|同步) 1 项/, /已覆盖/)
    equalFiles(from, to)
    assert.deepEqual(listing(from, true), before)
    const remain = listing(to, true)
    fs.renameSync(join(from, 'same'), join(base, 'moved'))
    await panel(p, isImport)
    await close(p)
    assert.deepEqual(listing(to, true), remain)
  })
test('TC-06 conflicting previews and selective retry', async (t) => {
  const { C, K, A, open, lib } = await env(t)
  for (const n of ['yes', 'gone', 'script', 'taken', 'target']) pack(C, n, 'new', true)
  pack(K, 'target', 'old', true)
  const p = await open(),
    d = dlg(p)
  await panel(p)
  for (const n of ['yes', 'gone', 'script', 'taken', 'target']) await check(d, label(n))
  await preview(p)
  await check(d, /允许覆盖「target」/)
  fs.renameSync(join(C, 'gone'), join(A, 'gone'))
  write(join(C, 'script/scripts/run.sh'), 'modified')
  pack(K, 'taken', 'external')
  write(join(K, 'target/assets/img.bin'), Buffer.from([44]))
  await commit(p, /^确认收录 5 项/, /需重新核对/, false)
  assert.equal(await d.locator('.outcome-list .problem').count(), 4)
  assert.deepEqual(fs.readdirSync(K).sort(), ['taken', 'target', 'yes'])
  assert.match(read(join(K, 'taken/SKILL.md')), /external/)
  assert.deepEqual(fs.readFileSync(join(K, 'target/assets/img.bin')), Buffer.from([44]))
  const done = listing(join(K, 'yes'), true)
  fs.renameSync(join(A, 'gone'), join(C, 'gone'))
  await click(d, /重新核对失败项/)
  await record(p, 'script').waitFor()
  assert.equal(await d.locator('.review-item').count(), 4)
  assert.equal(await record(p, 'yes').count(), 0)
  await commit(p, /^确认收录 2 项/, /已新增/)
  assert.deepEqual(listing(join(K, 'yes'), true), done)
  equalFiles(join(C, 'script'), join(K, 'script'))
  // Force a single staging write to fail after the work directory has been created.
  const completed = pack(C, 'done', 'new', true)
  const retry = pack(C, 'recoverable', 'new', true)
  const old = pack(K, 'recoverable', 'original', true)
  const oldBytes = listing(old, true)
  await panel(p)
  await check(d, label('done'))
  await check(d, label('recoverable'))
  await preview(p)
  await check(d, /允许覆盖「recoverable」/)
  const writeFile = fs.writeFileSync
  let faults = 0
  const fault = t.mock.method(fs, 'writeFileSync', (path, bytes, ...args) => {
    if (
      typeof path === 'string' &&
      path.startsWith(K + '/.playbook-sync-') &&
      path.endsWith('/new/SKILL.md') &&
      String(bytes).includes('name: "recoverable"')
    ) {
      faults++
      throw Error('fixture write interrupted')
    }
    return writeFile(path, bytes, ...args)
  })
  try {
    await commit(p, /^确认收录 2 项/, /已新增/, false)
  } finally {
    fault.mock.restore()
  }
  assert.equal(faults, 1)
  assert.equal(await d.locator('.outcome-list .problem').count(), 1)
  const interruptedStatus = await d.locator('.outcome-list .problem b').innerText()
  assert.match(await dialogText(p), /暂存/)
  assert.deepEqual(listing(old, true), oldBytes)
  equalFiles(completed, join(K, 'done'))
  const delivered = listing(join(K, 'done'), true)
  assert((await lib()).notes.every((n) => !n.path.includes('.playbook-sync-')))
  await shot(p, '06-interrupted')
  await click(d, /重新核对失败项/)
  await record(p, 'recoverable').waitFor()
  assert.equal(await d.locator('.review-item').count(), 1)
  assert(!(await box(d, /允许覆盖「recoverable」/).isChecked()))
  await check(d, /允许覆盖「recoverable」/)
  await commit(p, /^确认收录 1 项/, /已覆盖/)
  assert.deepEqual(listing(join(K, 'done'), true), delivered)
  equalFiles(retry, old)

  // Check the other direction after a permission-only edit, destination change and new occupant.
  pack(A, 'recoverable', 'before', true)
  await panel(p, false)
  await d.getByLabel('写入目标').selectOption('agents')
  for (const n of ['script', 'recoverable', 'done']) await check(d, label(n, '资产库'))
  await preview(p, false)
  await check(d, /允许覆盖「recoverable」/)
  const script = join(K, 'script/scripts/run.sh')
  assert.ok(fs.statSync(script).mode & 0o111)
  fs.chmodSync(script, 0o644)
  write(join(A, 'recoverable/assets/img.bin'), Buffer.from([10, 32, 40]))
  pack(A, 'done', 'third party')
  const changed = listing(A, true)
  const source = listing(K, true)
  await commit(p, /^确认同步 3 项/, /需重新核对/, false)
  assert.equal(await d.locator('.outcome-list .problem').count(), 3)
  assert.deepEqual(listing(A, true), changed)
  assert.deepEqual(listing(K, true), source)
  await click(d, '完成')
  await closed(p)

  const ed = await open('read/' + encodeURIComponent('skills/yes/SKILL.md'))
  await click(ed.locator('.reading'), '编辑')
  const bodyField = dlg(ed).getByLabel('正文', { exact: true })
  const original = await bodyField.inputValue()
  await bodyField.fill(original + '\n旧输入')
  await wait(dlg(ed), '草稿已暂存')
  pack(C, 'yes', 'external')
  await panel(p)
  await check(d, label('yes'))
  await preview(p)
  await check(d, /允许覆盖「yes」/)
  await commit(p, /^确认收录 1 项/, /已覆盖/)
  await ed.bringToFront()
  assert.match(await bodyField.inputValue(), /旧输入/)
  await click(dlg(ed), '保存')
  await wait(dlg(ed), /版本冲突|文件已被修改/)
  assert.match(await bodyField.inputValue(), /旧输入/)
  assert.match(read(join(K, 'yes/SKILL.md')), /external/)
  assert.doesNotMatch(read(join(K, 'yes/SKILL.md')), /旧输入/)
  assert.equal(interruptedStatus, '失败', 'Distinguish a failed copy from a stale preview')
})

const prompt = 'prompts/first.md',
  sop = 'sop/example.md',
  paper = 'inbox/raw.md',
  tool = 'tools/Codex/help.md',
  principle = 'principles/ref.md',
  story = 'cases/example.md'
const source = '[收件箱原文](../inbox/raw.md)'
const photo = '![示例图](../assets/shared.png)'
const shared = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL+WQAAAABJRU5ErkJggg==',
  'base64',
)
const processBody = '# 完整流程\n\n## 操作步骤\n\n- 确认证据\n- 检查结果\n\n' + source
const fixture = async ({ root, C, K, P, A, api }) => {
  pack(C, 'usable', 'one', true)
  pack(P, 'dev')
  pack(A, 'uncatalogued')
  pack(K, 'usable', 'one', true)
  write(join(root, paper), '# 原始想法\n\n虚构原文')
  write(join(root, prompt), '# 提取结论\n\n' + photo + '\n\n' + source)
  write(join(root, sop), processBody)
  write(join(root, tool), '# 快捷键')
  write(join(root, principle), '# 交叉链接\n\n[旧案例](../prompts/first.md)\n\n' + photo)
  write(join(root, story), '# 实践经过')
  write(join(root, 'assets/shared.png'), shared)
  await api('drafts', { fields: { category: 'prompts', name: '补充数据', text: '继续核对', path: prompt } })
}
const address = (path) => 'read/' + encodeURIComponent(path)
const six = ['提取结论', '完整流程', '快捷键', '交叉链接', '实践经过', 'usable']
async function trashFrom(reader) {
  await click(reader.locator('.reading'), '删除此资产')
  await button(dlg(reader), '确认移入回收站').waitFor()
}
async function restoreRow(p, n) {
  const d = dlg(p)
  await bin(p, n)
  await click(record(p, n), '恢复')
  await commit(p, '确认恢复', /已恢复/)
}
test('TC-07/08 hidden selections, one-item deletion, references, drafts and inbox status', async (t) => {
  const e = await env(t)
  await fixture(e)
  const { root, base, open, trash } = e
  const p = await open(),
    d = dlg(p)
  await click(p, '收藏「提取结论」')
  await button(p, '取消收藏「提取结论」').waitFor()
  const initial = listing(base, true)
  await click(p, '批量选择')
  assert(await button(p, '删除所选').isDisabled())
  assert.equal(await p.locator('.asset-pick').count(), 6)
  for (const n of six.slice(0, 2)) await check(p, '选择「' + n + '」')
  await p.getByLabel('类型筛选').selectOption('提示词')
  assert.equal(await p.locator('.asset-pick').count(), 1)
  await p.locator('.batch-strip summary').click()
  await click(p, '取消选择「完整流程」')
  assert.match(await p.locator('.batch-strip summary').innerText(), /已选 1 项/)
  await click(p, '取消选择「提取结论」')
  assert(await button(p, '删除所选').isDisabled())
  await click(p, '清除筛选')
  await batch(p, ...six.slice(0, 2))
  const previewText = await dialogText(p)
  assert.match(previewText, /共 2 篇资产/)
  for (const text of ['补充数据', principle, '原文将回到待整理', paper, '共享图片和本机 Skill 均保留'])
    assert(previewText.includes(text), text)
  assert.equal(previewText.split(paper).length - 1, 1)
  await shot(p, '08-impact')
  await click(d, '取消')
  assert.deepEqual(listing(base, true), initial)
  await panel(p)
  assert.equal(await d.getByText('删除此资产').count(), 0)
  await check(d, label('usable'))
  await close(p)
  await entry(p, '快捷键').click()
  await trashFrom(p)
  assert.equal(await d.locator('.review-item').count(), 1)
  assert.match(await dialogText(p), /快捷键/)
  await click(d, '取消')
  assert.deepEqual(listing(base, true), initial)
  const original = await open(address(paper))
  await wait(original.locator('.reading'), '原始想法')
  assert.equal(await button(original, '删除此资产').count(), 0)
  const templates = await open('templates')
  await templates.locator('.tile').first().waitFor()
  assert.equal(await button(templates, '批量选择').count(), 0)
  const views = ['assets', 'inbox', principle, '.playbook/drafts', sop]
  const protectedSet = () => views.map((x) => listing(join(root, x), true))
  const before = protectedSet()
  const first = await open(address(prompt))
  await trashFrom(first)
  assert.doesNotMatch(await dialogText(first), /回到待整理/)
  await commit(first, '确认移入回收站', /已移入回收站/)
  assert.deepEqual(protectedSet(), before)
  assert.equal(fs.existsSync(join(root, prompt)), false)
  assert(fs.existsSync(join(root, 'prompts')))
  const old = await open(address(prompt))
  await wait(old.locator('.reading'), /已移走/)
  const ref = await open(address(principle))
  await click(ref.locator('.reading'), '旧案例')
  await wait(ref, '目标已移走或不可用 · ' + prompt)
  const inbox = await open('inbox')
  await click(inbox.getByLabel('整理状态'), '已整理')
  await entry(inbox, '原始想法').waitFor()
  const other = await open()
  await batch(other, '完整流程')
  assert.match(await dialogText(other), /原文将回到待整理/)
  await commit(other, '确认移入回收站', /已移入回收站/)
  await inbox.reload()
  await click(inbox.getByLabel('整理状态'), '待整理')
  await entry(inbox, '原始想法').waitFor()
  await restoreRow(other, '完整流程')
  await inbox.reload()
  await click(inbox.getByLabel('整理状态'), '已整理')
  await entry(inbox, '原始想法').waitFor()
  assert.deepEqual(protectedSet(), before)
  assert.equal((await trash()).length, 1)
})
test('TC-09 all six types, restart, empty library, restoration and original creation times', async (t) => {
  const e = await env(t)
  await fixture(e)
  const { K, C, P, A, root, open, lib, restart, trash } = e
  const skillFile = join(K, 'usable/SKILL.md')
  const fields = '<!-- playbook:v1 {"scenes":["学习研究"],"tools":["Codex"],"tags":["回收测试"]} -->'
  write(
    skillFile,
    read(skillFile).replace('# usable', fields + '\n<!-- playbook-status: 需复查 -->\n# usable'),
  )
  const roots = [
    K,
    C,
    P,
    A,
    ...['prompts', 'sop', 'tools', 'principles', 'cases', 'assets', 'inbox', '.playbook/drafts'].map((n) =>
      join(root, n),
    ),
  ]
  const before = roots.map((x) => listing(x))
  const p = await open(),
    d = dlg(p)
  await click(p, '收藏「usable」')
  await button(p, '取消收藏「usable」').waitFor()
  await entry(p, 'usable').click()
  await click(p.locator('.reading'), '返回列表')
  const history = await open('history')
  await entry(history, 'usable').waitFor()
  const initial = await lib()
  const stored = initial.notes.find((n) => n.path === skill).info
  assert.deepEqual(stored.scenes, ['学习研究'])
  assert.deepEqual(stored.tools, ['Codex'])
  assert.deepEqual(stored.tags, ['回收测试'])
  assert.equal(stored.state, '需复查')
  await batch(p, ...six)
  await record(p, 'usable').locator('summary').click()
  assert.match(await record(p, 'usable').innerText(), /可执行/)
  assert.match(await dialogText(p), /本机 Skill 均保留/)
  await commit(p, '确认移入回收站', /已移入回收站/)
  assert.equal((await lib()).notes.length, 1)
  assert.deepEqual((await lib()).favorites, [])
  await wait(p, '这里还没有内容')
  await bin(p, 'usable')
  assert.equal(await d.locator('.review-item').count(), 6)
  assert.match(await record(p, 'usable').innerText(), /原为收藏|移入 · 版本/)
  await shot(p, '09-trash')
  await close(p)
  for (const page of ['favorites', 'history', 'home']) {
    const v = await open(page)
    await v.locator('.jot,.result-set').first().waitFor()
    assert.equal(await v.getByText('usable', { exact: true }).count(), 0)
  }
  await p.getByLabel('当前列表内搜索').fill('usable')
  await wait(p, '没有符合条件的条目')
  await click(p, '查看统计')
  await wait(d, /本地库共 0 篇资产/)
  await close(p)
  fs.rmdirSync(join(root, 'tools/Codex'))
  await restart()
  const r = await open()
  assert.equal((await trash()).length, 6)
  for (const [i, n] of six.entries()) {
    await restoreRow(r, n)
    assert.equal((await trash()).length, 5 - i)
  }
  assert.deepEqual(
    roots.map((x) => listing(x)),
    before,
  )
  const now = await lib()
  assert.deepEqual(now.favorites, ['skills/usable/SKILL.md'])
  for (const n of initial.notes) {
    const restored = now.notes.find((x) => x.path === n.path)
    assert.equal(restored.created, n.created)
    assert.deepEqual(restored.info, n.info)
  }
})

const skill = 'skills/usable/SKILL.md'
test('TC-10 reimport, collisions, old versions and isolated browsing history', async (t) => {
  const e = await env(t)
  await fixture(e)
  const { root, C, A, P, K, open, lib, move, api, trash } = e
  const original = [A, P, 'assets', 'inbox', '.playbook/drafts'].map((x) =>
    x.startsWith('/') ? x : join(root, x),
  )
  const checkOriginal = () => original.map((x) => listing(x, true))
  const preserved = checkOriginal()
  const p = await open(),
    d = dlg(p)
  await entry(p, '完整流程').click()
  await check(p.locator('.steps'), '确认证据')
  await click(p.locator('.reading'), '返回列表')
  await click(p, '收藏「usable」')
  await button(p, '取消收藏「usable」').waitFor()
  await entry(p, 'usable').click()
  await trashFrom(p)
  await commit(p, '确认移入回收站', /已移入回收站/)
  const first = (await trash())[0]
  assert.equal(first.favorite, true)
  await panel(p, false)
  assert.equal(await row(p, 'usable').count(), 0)
  await close(p)
  await panel(p)
  assert.match(await row(p, 'usable').innerText(), /未收录/)
  await close(p)
  pack(C, 'usable', 'new')
  const c = listing(C, true)
  await panel(p)
  await check(d, label('usable'))
  await preview(p)
  await commit(p, '确认收录 1 项', /已新增/)
  assert.deepEqual((await lib()).favorites, [])
  const h = await open('history')
  await entry(h, '完整流程').waitFor()
  assert.equal(await entry(h, 'usable').count(), 0)
  await bin(p, 'usable')
  assert.match(await dialogText(p), /原路径已被占用/)
  assert(await button(record(p, 'usable'), '恢复').isDisabled())
  await shot(p, '10-collision')
  await close(p)
  await batch(p, 'usable')
  await commit(p, '确认移入回收站', /已移入回收站/)
  assert.equal((await trash()).length, 2)
  await bin(p, 'usable')
  const records = record(p, 'usable')
  assert.equal(await records.count(), 2)
  const old = records.filter({ hasText: first.id.slice(0, 8) })
  await click(old, '彻底删除')
  await wait(d, /工作台将无法恢复此版本/)
  await click(d, '返回回收站')
  assert.equal(await records.count(), 2)
  await click(old, '恢复')
  await commit(p, '确认恢复', /已恢复/)
  assert.match(read(join(root, skill)), /版本 one/)
  assert.deepEqual((await lib()).favorites, [skill])
  const recovered = listing(K, true)
  await bin(p, 'usable')
  await click(record(p, 'usable'), '彻底删除')
  await commit(p, '确认彻底删除', /已彻底删除/)
  assert.deepEqual(await trash(), [])
  assert.deepEqual(listing(C, true), c)
  assert.deepEqual(listing(K, true), recovered)
  await move(sop)
  await api('save', { path: sop, content: processBody })
  const recreated = await open(address(sop))
  await wait(recreated.locator('.steps'), '0 / 2 已完成')
  assert(!(await box(recreated.locator('.steps'), '确认证据').isChecked()))
  assert.deepEqual(checkOriginal(), preserved)
})
test('TC-11 stale editor and both transfer previews after byte-identical restoration', async (t) => {
  const e = await env(t)
  await fixture(e)
  const { open, move, apply, K, C, A, lib, trash } = e
  const current = join(K, 'usable/SKILL.md')
  write(current, read(current).replace('# usable', '<!-- playbook:v1 {"tags":["个性标签"]} -->\n# usable'))
  const old = listing(K)
  const local = listing(C, true),
    target = listing(A, true)
  const f = await open(address(skill))
  await click(f.locator('.reading'), '编辑')
  const input = dlg(f).getByLabel('正文', { exact: true })
  const buffered = (await input.inputValue()) + '\n保留输入'
  await input.fill(buffered)
  await wait(dlg(f), '草稿已暂存')
  const i = await open(),
    o = await open()
  await panel(i)
  await check(dlg(i), label('usable'))
  await preview(i)
  assert.match(await dialogText(i), /相同，跳过/)
  await panel(o, false)
  await dlg(o).getByLabel('写入目标').selectOption('agents')
  await check(dlg(o), label('usable', '资产库'))
  await preview(o, false)
  await move(skill)
  await f.bringToFront()
  await click(dlg(f), '保存')
  await wait(dlg(f), /原路径已移走|文件已被修改或移走/)
  assert(!fs.existsSync(current))
  assert.equal(await input.inputValue(), buffered)
  assert.equal((await apply('assets', restore((await trash())[0].id)))[0].status, 'restored')
  await i.bringToFront()
  await commit(i, '确认跳过', /需重新核对/)
  await o.bringToFront()
  await commit(o, /^确认同步 1 项/, /需重新核对/)
  await f.bringToFront()
  await f.evaluate(() => dispatchEvent(new Event('focus')))
  await wait(dlg(f), /版本冲突/)
  assert.equal(await input.inputValue(), buffered)
  await click(dlg(f), '保存')
  await wait(dlg(f), /文件已变化，请先处理版本冲突|文件已被修改或移走/)
  await click(dlg(f), '另存为')
  await dlg(f).getByLabel('Skill 标识').waitFor()
  assert.match(await input.inputValue(), /保留输入/)
  assert.deepEqual(listing(A, true), target)
  assert.deepEqual(listing(K), old)
  assert.deepEqual(listing(C, true), local)
  await panel(i)
  assert.match(await row(i, 'usable').innerText(), /已收录/)
  await close(i)
  write(join(C, 'usable/references/sample.md'), '变更')
  await panel(i)
  assert.match(await row(i, 'usable').innerText(), /存在差异/)
  assert.deepEqual(listing(K), old)
  assert((await lib()).notes.some((n) => n.path === skill))
})

test('TC-12 changed selections, mixed outcomes, restoration and interrupted purge', async (t) => {
  const e = await env(t)
  await fixture(e)
  const { root, K, open, api, trash, lib, restart } = e
  const local = join(root, '.playbook')
  fs.chmodSync(join(K, 'usable/references'), 0o555)
  const p = await open(),
    d = dlg(p)
  await click(p, '收藏「提取结论」')
  await button(p, '取消收藏「提取结论」').waitFor()
  await batch(p, '提取结论', '完整流程', '快捷键', 'usable')
  write(join(root, sop), processBody + '\n外部修改')
  write(join(K, 'usable/assets/img.bin'), Buffer.from([8, 0, 14]))
  fs.chmodSync(join(root, 'prompts'), 0o555)
  try {
    await commit(p, '确认移入回收站', /已移入回收站/, false)
    assert.equal(await d.locator('.outcome-list .problem').count(), 3)
    assert.equal((await trash()).length, 1)
    assert.deepEqual((await lib()).favorites, [prompt])
    assert.equal((await lib()).notes.length, 6)
    assert.match(read(join(root, sop)), /外部修改/)
    assert.deepEqual(fs.readFileSync(join(K, 'usable/assets/img.bin')), Buffer.from([8, 0, 14]))
  } finally {
    fs.chmodSync(join(root, 'prompts'), 0o755)
  }
  const success = (await trash())[0]
  assert.equal(success.path, tool)
  await click(d, /重新核对失败项/)
  await button(d, '确认移入回收站').waitFor()
  assert.equal(await d.locator('.review-item').count(), 3)
  await commit(p, '确认移入回收站', /已移入回收站/)
  assert.equal((await trash()).length, 4)
  assert.deepEqual(
    (await trash()).find((x) => x.id === success.id),
    success,
  )
  const stale = await api('assets/preview', purge(success.id))
  await restoreRow(p, '快捷键')
  const checkOriginal = listing(join(root, tool), true)
  assert.ok((await api('assets/commit', { token: stale.token })).results[0].error)
  assert.deepEqual(listing(join(root, tool), true), checkOriginal)
  const skillRecord = (await trash()).find((x) => x.path === skill)
  const original = join(local, 'trash', skillRecord.id, 'original')
  const protectedSub = join(original, 'references')
  try {
    await bin(p, 'usable')
    await click(record(p, 'usable'), '彻底删除')
    await commit(p, '确认彻底删除', /清除中断/)
  } finally {
    fs.chmodSync(protectedSub, 0o755)
  }
  const incomplete = listing(original, true)
  await restart()
  const next = await open()
  await bin(next, 'usable')
  const partial = record(next, 'usable')
  assert.match(await partial.innerText(), /清除中断/)
  assert.equal(await button(partial, '恢复').count(), 0)
  assert.deepEqual(listing(original, true), incomplete)
  await shot(next, '12-partial')
  await click(partial, '继续彻底删除')
  await commit(next, '确认彻底删除', /已彻底删除/)
  assert(!fs.existsSync(original))
  await bin(next, '提取结论')
  await click(record(next, '提取结论'), '恢复')
  fs.chmodSync(local, 0o555)
  try {
    await commit(next, '确认恢复', /失败|需重新核对/)
  } finally {
    fs.chmodSync(local, 0o700)
  }
  await restart()
  const fresh = await open()
  await bin(fresh, '提取结论')
  assert.match(await record(fresh, '提取结论').innerText(), /原件已回到原位置/)
  await click(record(fresh, '提取结论'), '完成恢复')
  await commit(fresh, '确认恢复', /已恢复/)
  assert.deepEqual((await lib()).favorites, [prompt])
  assert.equal((await trash()).length, 1)
})
test('TC-13 real HTTP action authorization and path boundaries', async (t) => {
  const e = await env(t)
  await fixture(e)
  const { C, P, K, post, api, base, root, restart } = e
  const probe = join(base, 'outside/dummy.txt')
  write(probe, 'test-guard-external')
  const bad = pack(C, 'bad')
  fs.symlinkSync(probe, join(bad, 'readme.txt'))
  const snapshot = listing(base, true)
  const scan = await api('skill-sync/scan', {})
  assert.equal(scan.items.find((x) => x.name === 'bad').status, 'blocked')
  assert.ok(!JSON.stringify(scan).includes('test-guard-external'))
  assert.ok(!JSON.stringify(scan).includes(base))
  const pre = await api('skill-sync/preview', outgoing('usable'))
  const item = pre.items[0]
  const plans = await api('assets/preview', remove(prompt))
  const deny = async (route, fields, origin) => {
    const r = await post(route, fields, origin)
    assert([400, 403, 404, 409].includes(r.status), route + ' ' + r.status)
    const response = await r.text()
    assert.ok(!response.includes('test-guard-external') && !response.includes(base))
  }
  await deny('skill-sync/scan', {}, 'https://other.invalid')
  await deny('skill-sync/commit', { token: pre.token }, 'https://other.invalid')
  await deny('assets/preview', remove(prompt), 'https://other.invalid')
  await deny('assets/commit', { token: plans.token }, 'https://other.invalid')
  await deny('skill-sync/diff', { token: pre.token, id: item.id, path: '../../outside/dummy.txt' })
  await deny('skill-sync/diff', { token: pre.token, id: 'library/stranger', path: 'SKILL.md' })
  await deny('skill-sync/preview', { ...outgoing('usable'), target: 'project' })
  await deny('skill-sync/preview', incoming('bad'))
  await deny('skill-sync/preview', incoming('../outside'))
  await deny('skill-sync/scan', { sources: [C] })
  await deny('skill-sync/commit', { token: plans.token })
  await deny('assets/commit', { token: pre.token })
  await deny('assets/commit', { token: plans.token, action: 'purge' })
  for (const name of [
    paper,
    probe,
    '../outside/dummy.txt',
    'templates/sop.md',
    '.playbook/drafts/sample.md',
    'assets/shared.png',
    join(C, 'usable/SKILL.md'),
    join(P, 'dev/SKILL.md'),
  ])
    await deny('assets/preview', remove(name))
  await deny('assets/preview', purge('../outside'))
  await api('skill-sync/cancel', { token: pre.token })
  await deny('skill-sync/commit', { token: pre.token })
  await restart()
  await deny('assets/commit', { token: plans.token })
  assert.deepEqual(listing(base, true), snapshot)
  const next = await api('assets/preview', remove(prompt))
  assert.equal((await api('assets/commit', { token: next.token })).results[0].status, 'trashed')
  const taken = listing(base, true)
  await deny('assets/commit', { token: next.token })
  assert.deepEqual(listing(base, true), taken)
  const sync = await api('skill-sync/preview', outgoing('usable'))
  assert.equal((await api('skill-sync/commit', { token: sync.token })).results[0].status, 'created')
  const synced = listing(base, true)
  await deny('skill-sync/commit', { token: sync.token })
  assert.deepEqual(listing(base, true), synced)
})

for (const touch of [false, true])
  test(
    'TC-14 ' + (touch ? 'touch' : 'keyboard') + ' import, export, delete, restore and purge',
    async (t) => {
      const { C, A, K, open, requests } = await env(t, touch)
      const n = 'a-' + 'long-name-'.repeat(5) + 'skill'
      const input = pack(A, n, 'mobile', true)
      const p = await open(),
        d = dlg(p)
      const modality = touch ? 'touch' : 'keyboard'
      const selected = box(d, label(n, '通用用户目录'))
      const press = async (loc, key = 'Enter') => {
        await loc.waitFor()
        if (touch) await loc.tap()
        else {
          for (let i = 0; i < 100; i++) {
            if (await loc.evaluate((el) => el === document.activeElement)) break
            await p.keyboard.press('Tab')
          }
          assert(
            await loc.evaluate((el) => el === document.activeElement),
            'Not reachable via keyboard: ' + String(loc),
          )
          await p.keyboard.press(key)
        }
      }
      const act = (text, scope = d) => press(button(scope, text))
      // Hold each loopback submission until the user attempts to submit again.
      const here = new URL(p.url()).origin
      let delay
      await p.route(
        (url) => url.origin === here && url.pathname.endsWith('/commit'),
        async (route) => {
          await delay
          return route.continue()
        },
      )
      const confirm = async (text, expected) => {
        let release
        delay = new Promise((resolve) => (release = resolve))
        const pending = p.waitForRequest((req) => req.url().endsWith('/commit'))
        await act(text)
        await pending
        const busy = button(d, '处理中…')
        try {
          await busy.waitFor()
          assert(await busy.isDisabled())
          if (touch) {
            const { x, y, width, height } = await busy.boundingBox()
            await p.touchscreen.tap(x + width / 2, y + height / 2)
          } else {
            await p.keyboard.press('Enter')
            await p.keyboard.press('Escape')
          }
          assert(await busy.isVisible())
        } finally {
          release()
        }
        await wait(d, expected)
        await act('完成')
        await closed(p)
      }
      const scanButton = button(p, '扫描本机 Skill')
      await press(scanButton)
      await selected.waitFor()
      if (!touch) {
        await p.keyboard.press('Escape')
        await closed(p)
        assert(await scanButton.evaluate((e) => document.activeElement === e), 'scan trigger focus')
        await press(scanButton)
        await selected.waitFor()
      }
      await press(selected, 'Space')
      assert(await selected.isChecked())
      await shot(p, '14-' + modality + '-scan')
      await act('预览收录')
      await act('返回选择')
      assert(await selected.isChecked())
      await act('预览收录')
      await button(d, '确认收录 1 项').waitFor()
      await shot(p, '14-' + modality + '-preview')
      await confirm('确认收录 1 项', '已新增')
      equalFiles(input, join(K, n))
      await act('同步到 Codex', p)
      const target = d.getByLabel('写入目标')
      assert.equal(await target.inputValue(), 'codex')
      await press(box(d, label(n, '资产库')), 'Space')
      await act('预览同步')
      await confirm('确认同步 1 项', '已新增')
      equalFiles(input, join(C, n))
      const select = async () => {
        if (await button(p, '批量选择').count()) await act('批量选择', p)
        await press(box(p, '选择「' + n + '」'), 'Space')
        await act('删除所选', p)
        await button(d, '确认移入回收站').waitFor()
        await shot(p, '14-' + modality + '-delete')
        await confirm('确认移入回收站', '已移入回收站')
        assert(!fs.existsSync(join(K, n)))
      }
      await select()
      await act('回收站', p)
      await act('恢复')
      await confirm('确认恢复', '已恢复')
      equalFiles(input, join(K, n))
      await select()
      await act('回收站', p)
      await act('彻底删除')
      await wait(d, /工作台将无法恢复此版本/)
      await shot(p, '14-' + modality + '-purge')
      await confirm('确认彻底删除', '已彻底删除')
      assert.equal(requests.filter((u) => u.endsWith('/commit')).length, 6)
      equalFiles(input, join(C, n))
    },
  )
test('TC-15 legacy UI opens current files without clearing versions or synchronizing', async (t) => {
  assert(process.env.V1_SNAPSHOT, 'Please supply V1_SNAPSHOT pointing to a pre-feature build')
  const oldServer = join(process.env.V1_SNAPSHOT, 'web/server/main.mjs')
  assert.equal(
    sha(fs.readFileSync(oldServer)),
    '5b34b0de25889ddff87018ca2d2099a291087cc956460dc41fd7323e8eac282a',
  )
  const prior = await import(pathToFileURL(oldServer).href)
  const { base, root, C, A, K, open, lib, move, restart, trash, apply } = await env(t)
  pack(C, 'forwards', 'old', true)
  assert.equal((await apply('skill-sync', incoming('forwards')))[0].status, 'created')
  assert.equal((await apply('skill-sync', outgoing('forwards')))[0].status, 'created')
  write(join(root, story), '# 回退时保留')
  await move(story)
  const previous = await trash()
  const before = listing(base, true)
  await restart(prior.app)
  const old = await open(address('skills/forwards/SKILL.md'))
  await wait(old.locator('.reading'), 'forwards')
  await wait(old.locator('.reading'), /版本 old/)
  assert.equal((await lib()).notes.length, 1)
  assert.equal(await button(old, '查看完整目录').count(), 0)
  await shot(old, '15-legacy')
  await old.close()
  await restart()
  const p = await open()
  await bin(p, '回退时保留')
  assert.deepEqual(await trash(), previous)
  equalFiles(join(C, 'forwards'), join(A, 'forwards'))
  equalFiles(join(C, 'forwards'), join(K, 'forwards'))
  assert.deepEqual(listing(base, true), before)
})
