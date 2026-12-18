import { chromium } from 'playwright'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { fixture, client, meta, tinyPNG, read, version } from './fixture.mjs'
const browser = await chromium.launch({ channel: 'chrome', headless: true })
console.log(new Date().toISOString(), process.version, browser.version(), version())
const tests = []
function check(id, run) {
  tests.push({ id, run })
}
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const click = (scope, name) => scope.getByRole('button', { name, exact: true }).click()
const label = (scope, name) => scope.getByLabel(name, { exact: true })
const paths = (scope) =>
  scope.locator('.entry').evaluateAll((nodes) => nodes.map((n) => n.dataset.path))
const entry = (scope, path) => scope.locator('[data-path="' + path + '"]')
const input = (scope, name, value) => label(scope, name).fill(value)
const text = (scope, v) => scope.getByText(v, { exact: true }).first().waitFor()
const clip = (page) => page.evaluate(() => navigator.clipboard.readText())
const accept = (p) => p.once('dialog', (d) => d.accept())
const discard = async (p) => {
  accept(p)
  await click(p.locator('dialog'), '放弃草稿')
  await p.locator('dialog').waitFor({ state: 'hidden' })
}
const split = (p) => p.locator('.reading')
const save = async (d) => {
  await click(d, '保存')
  await d.waitFor({ state: 'hidden' })
}
const nav = (page, name) => page.locator('nav button').filter({ hasText: name }).first().click()
const refresh = async (page) => {
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/library')),
    page.waitForResponse((r) => r.url().endsWith('/api/drafts')),
    page.getByTitle('刷新资料库').click(),
  ])
  await page.evaluate(
    () => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res))),
  )
}
async function run({ id, run }) {
  const ctx = await browser.newContext({
    permissions: ['clipboard-read', 'clipboard-write'],
    viewport: { width: 1440, height: 900 },
  })
  ctx.setDefaultTimeout(3500)
  const page = await ctx.newPage(),
    errors = [],
    external = [],
    writes = []
  try {
    await fixture(async (f) => {
      const origin = await f.start()
      ctx.on('page', (p) => p.on('pageerror', (err) => errors.push(err.message)))
      page.on('pageerror', (err) => errors.push(err.message))
      ctx.on('request', (r) => {
        if (r.url().startsWith('http') && !r.url().startsWith(origin + '/')) external.push(r.url())
        if (r.method() === 'POST') writes.push(new URL(r.url()).pathname)
      })
      const go = async (p = page) => {
        const t = performance.now()
        await p.goto(origin)
        await p.locator('.metrics').waitFor()
        return Math.round(performance.now() - t)
      }
      const open = async (path, p = page) => {
        await entry(p, path).click()
        await text(split(p), path)
      }
      await run({
        ...f,
        ctx,
        p: page,
        api: client(origin),
        go,
        origin,
        open,
        r: split(page),
        d: page.locator('dialog'),
        list: page.locator('.listing'),
        writes,
      })
      assert.deepEqual(errors, [])
      assert.deepEqual(external, [])
    })
    console.log('PASS', id)
  } catch (err) {
    console.error(
      'FAIL',
      id,
      err.message,
      err.stack
        .split('\n')
        .filter((s) => s.includes('browser.mjs:'))
        .slice(0, 2),
      errors,
      external,
    )
    console.error((await page.locator('body').innerText()).slice(-320))
    process.exitCode = 1
  } finally {
    await ctx.close()
  }
}
const source = 'inbox/整理 原文(例).md'
check('01-05-18', async ({ p, r, d, put, api, go, open, writes, snapshot, file }) => {
  put('assets/p.png', tinyPNG)
  put('private/私有.md', '绝不显示')
  await api('drafts', { fields: { category: 'sop', name: '私人草稿', text: '私有材料' } })
  await go()
  const metrics = () => p.locator('.metrics b').allTextContents()
  assert.deepEqual(await metrics(), ['0', '0', '0', '0', '0'])
  assert.equal(await p.locator('.tile').count(), 6)
  assert.equal(await p.locator('.charts,article').count(), 0)
  put(source, '原话甲乙，先检查输入')
  await p.reload()
  await p.locator('.metrics').waitFor()
  assert.deepEqual((await metrics()).slice(0, 2), ['0', '1'])
  const snap = snapshot(source)
  put('inbox/另一篇.md', '第二条')
  await refresh(p)
  await open(source)
  await click(r, '交给 Codex 整理')
  await d.locator('select').selectOption('cases')
  const req = label(d, '整理请求')
  const value = await req.inputValue()
  for (const s of [source, '保留原文', '先脱敏', '预览', '批准', '案例复盘'])
    assert(value.includes(s))
  assert(!/原话甲乙|私有|另一篇|私人|assets|Users|private/.test(value))
  await req.fill(value + '\n仅预览')
  await click(d, '复制请求')
  await text(p, '已复制到剪贴板')
  assert.equal(await clip(p), value + '\n仅预览')
  await click(d, '取消')
  assert.deepEqual(writes, [])
  await text(r, '待整理')
  const begin = async () => {
    await click(r, '整理为…')
    await click(r, 'SOP')
    await d.locator('.proof').getByText('原话甲乙，先检查输入').waitFor()
  }
  await begin()
  await click(d, '关闭')
  assert.deepEqual(snapshot(source), snap)
  const occupied = 'sop/软件研发/整理 原文(例).md'
  put(occupied, '保留同名')
  await click(r, 'SOP')
  await click(d, '保存')
  await d.getByText(/已存在同名/).waitFor()
  assert.equal(read(file(occupied)), '保留同名')
  await text(r, '待整理')
  await input(d, '标题', '第一篇')
  fs.unlinkSync(file(occupied))
  await save(d)
  const target = 'sop/软件研发/第一篇.md'
  await text(r, target)
  const raw = read(file(target))
  const href = raw.match(/\[收件箱原文\]\((.+)\)/)[1]
  assert.equal(decodeURIComponent(href), '../../' + source)
  await r.locator('.relations button').click()
  await text(r, source)
  await text(r, '已整理')
  await p.reload()
  await p.locator('.metrics').waitFor()
  assert.deepEqual((await metrics()).slice(0, 2), ['1', '1'])
  assert.equal(await p.locator('.donut b').textContent(), '1')
  assert.equal(await p.locator('.trend circle').count(), 7)
  await click(p, '新建资产')
  assert.equal(await d.locator('.tile').count(), 6)
  await click(d, '关闭')
  await p.locator('.metrics button').nth(1).click()
  assert.deepEqual(await paths(p), ['inbox/另一篇.md'])
  await nav(p, '收件箱')
  await open(source)
  const other = 'sop/软件研发/另一份.md'
  put(other, '# 另一份\n\n[收件箱原文](' + href + ')')
  await refresh(p)
  await text(r.locator('.relations'), '另一份')
  assert.equal(await r.locator('.relations button').count(), 2)
  put(target, '[收件箱原文](../../inbox/missing.md)')
  await refresh(p)
  assert.equal(await r.locator('.relations button').count(), 1)
  await text(r, '已整理')
  put(other, '~~~\n[收件箱原文](' + href + ')\n~~~')
  await refresh(p)
  await text(r, '待整理')
  assert.equal(await r.locator('.relations button').count(), 0)
  assert.deepEqual(snapshot(source), snap)
})
const sop = 'sop/软件研发/主线.md'
const skill = 'skills/review-demo/SKILL.md'
const tool = 'tools/Codex/工作树.md'
const prompt = 'prompts/学习研究/讲解.md'
const oldCase = 'cases/旧文.md'
check('02-03-04', async ({ p, d, r, go, open, put, file, snapshot, api }) => {
  const bad = ['<!-- playbook:v1 {x} -->', meta({}) + meta({}), '<!-- playbook:v3 {} -->']
  bad.forEach((x, i) => put('cases/' + i + '.md', x + '\n# 异常' + i))
  const fenced = '~~~\n<!-- playbook-status: 已验证 -->\n~~~'
  put(sop, '# 主线\n\n' + fenced)
  const header = '---\r\nname: review-demo\r\ndescription: 复核条件\r\nfoo: keep\r\n---\r\n'
  const tail =
    '# 技能\r\n\r\n## 步骤\r\n\r\n' + fenced.replaceAll('\n', '\r\n') + '\r\n\r\n自定义\r\n'
  put(skill, header + tail)
  put(tool, meta({ scenes: ['研发'], tags: ['工具'] }) + '# 工作树')
  put(prompt, '# 讲解')
  put(oldCase, '无标题旧文')
  const originals = [tool, prompt, oldCase].map(snapshot)
  await go()
  await nav(p, '全部资产')
  for (const path of [tool, prompt, oldCase]) {
    await open(path)
    await click(r, '加入收藏')
    await r.getByTitle('取消收藏').waitFor()
  }
  assert.deepEqual([tool, prompt, oldCase].map(snapshot), originals)
  await open(prompt)
  await text(r, '场景 · 学习研究')
  await open(tool)
  await text(r, '工具 · Codex')
  assert(!(await r.innerText()).includes('场景 · Codex'))
  await click(r, '编辑')
  await input(d, '工具', '')
  await save(d)
  for (const [idx, x] of bad.entries()) {
    const path = 'cases/' + idx + '.md'
    await open(path)
    await r.getByRole('alert').waitFor()
    await click(r, '源码')
    assert((await r.locator('.raw').textContent()).includes(x))
    await click(r, '编辑')
    assert(await label(d, '标签').isDisabled())
    await click(d, '关闭')
    assert.equal(read(file(path)), x + '\n# 异常' + idx)
  }
  await open(skill)
  await r.getByText(/复核条件/).waitFor()
  await click(r, '源码')
  assert.equal(await r.locator('.raw').textContent(), header + tail)
  await click(r, '正文')
  await click(r, '编辑')
  await input(d, '标签', '新增')
  await save(d)
  assert.equal(read(file(skill)), header + meta({ tags: ['新增'] }).trimEnd() + '\r\n' + tail)
  assert.equal(await entry(p, sop).locator('.badge').textContent(), '待验证')
  await open(sop)
  await text(r, '待验证')
  await click(r, '编辑')
  await input(d, '场景', '软件研发，个人生产力')
  await input(d, '工具', 'Codex， codex ， ')
  await input(d, '标签', '评审，文档')
  const status = label(d, '验证状态')
  p.once('dialog', (modal) => modal.dismiss())
  await status.selectOption('已验证')
  assert.equal(await status.inputValue(), '待验证')
  const body = label(d, '正文')
  await body.fill((await body.inputValue()) + '\n\n本机测试结果通过')
  accept(p)
  await status.selectOption('已验证')
  await save(d)
  await text(r, '已验证')
  for (const scene of ['软件研发', '个人生产力']) {
    await nav(p, 'SOP')
    await label(p, '场景筛选').selectOption(scene)
    await label(p, '工具筛选').selectOption('Codex')
    assert.deepEqual(await paths(p), [sop])
    await open(sop)
    if (scene === '软件研发') {
      await click(r, '编辑')
      await status.selectOption('需复查')
      await input(d, '标签', '评审，补充')
      await save(d)
    }
    await text(r, '标签 · 补充')
    await text(r, '需复查')
  }
  const raw = read(file(sop))
  assert(raw.includes(fenced) && raw.includes('本机测试结果通过'))
  await fixture(async (other) => {
    for (const path of [tool, sop]) other.put(path, read(file(path)))
    const notes = (await client(await other.start())('library')).notes
    const a = notes.find((n) => n.path === tool).info,
      b = notes.find((n) => n.path === sop).info
    assert.deepEqual([a.scenes, a.tools, a.tags], [['研发'], [], ['工具']])
    assert.deepEqual(
      [b.scenes, b.tools, b.tags],
      [['软件研发', '个人生产力'], ['Codex'], ['评审', '补充']],
    )
  })
})
check('06', async ({ p, r, go, put, open, file, snapshot }) => {
  put(sop, '# A')
  put(prompt, '# B')
  fs.utimesSync(file(sop), 1600000000, 1600000000)
  const before = [sop, prompt].map(snapshot)
  await go()
  await nav(p, '全部资产')
  await open(sop)
  await click(r, '加入收藏')
  await r.getByTitle('取消收藏').waitFor()
  await open(prompt)
  await open(sop)
  await p.reload()
  await p.locator('.metrics').waitFor()
  assert.deepEqual(
    await p.locator('.shelves section').first().locator('.shelf').allTextContents(),
    ['A'],
  )
  assert.deepEqual(await p.locator('.shelves section').nth(1).locator('.shelf').allTextContents(), [
    'A',
    'B',
  ])
  assert.deepEqual(await paths(p), [prompt, sop])
  await nav(p, '最近浏览')
  await click(p, '清空历史')
  assert.deepEqual(await paths(p), [])
  await nav(p, '我的收藏')
  assert.deepEqual(await paths(p), [sop])
  assert.deepEqual([sop, prompt].map(snapshot), before)
  await open(sop)
  fs.renameSync(file(sop), file('sop/重名.md'))
  await refresh(p)
  assert.deepEqual(await paths(p), [])
  await nav(p, '最近浏览')
  assert.deepEqual(await paths(p), [])
})
check('07-08-12', async ({ p, go, r, list, open, put, snapshot, file }) => {
  const x = ['软件研发', '日常办公']
  const scenes = [[x[0]], [x[1]], x, x, x, x, ['其他']]
  const refs = scenes.map((v, i) => {
    const path = 'sop/' + i + '.md'
    put(
      path,
      meta({ scenes: v, tools: [i === 3 ? '其他' : 'Codex'], tags: [i === 4 ? '其他' : '评审'] }) +
        '# 例子' +
        i +
        '\n\n全库词' +
        (i === 5 ? '\n\n<!-- playbook-status: 需复查 -->' : ''),
    )
    return path
  })
  const others = [source, prompt, skill, tool, oldCase, 'principles/原则.md']
  others.forEach((path) => put(path, '全库词'))
  const query = label(p, '当前列表内搜索')
  const load = await go()
  await nav(p, 'SOP')
  const t = performance.now()
  for (const [dimension, value] of [
    ['场景', x[0]],
    ['场景', x[1]],
    ['工具', 'Codex'],
    ['标签', '评审'],
    ['状态', '待验证'],
  ]) {
    await label(p, dimension + '筛选').selectOption(value)
  }
  assert.deepEqual((await paths(p)).sort(), refs.slice(0, 3))
  console.log(
    'TC-22 13 records, first browser load ms',
    load,
    'five selectors + readback ms',
    Math.round(performance.now() - t),
  )
  await query.fill('例子1')
  assert.deepEqual(await paths(p), [refs[1]])
  await click(p, '卡片视图')
  await query.fill('无结果')
  await text(p, '没有符合条件的条目')
  assert.equal(await list.locator('.chips button').count(), 5)
  await query.fill('')
  assert.deepEqual((await paths(p)).sort(), refs.slice(0, 3))
  await p.keyboard.press('Control+k')
  await label(p, '搜索全部内容').fill('全库词')
  assert.deepEqual((await paths(p)).sort(), [...refs, ...others].sort())
  await p.keyboard.press('Escape')
  assert.equal(await list.locator('.chips button').count(), 5)
  assert.equal(await list.locator('.cards article').count(), 3)
  await click(p, '列表视图')
  await list.locator('.chips button').last().click()
  assert.equal(await list.locator('.chips button').count(), 4)
  await click(p, '清除筛选')
  assert.equal(await list.locator('.entry').count(), 7)
  fs.rmSync(file('sop'), { recursive: true })
  const block = '请复核 {{name}}\n  追加 {{title}}\nC++ <img onclick=1>'
  const code = (body) => '\n\n```\n' + body + '\n```\n'
  const raw =
    meta({ tools: ['Codex'] }) +
    '# 评审A\n\n## 输入示例' +
    code('测试') +
    '\n## 可直接复制的提示词' +
    code(block) +
    '\n## 验收\n核对输出'
  put(prompt, raw)
  put(sop, '# 只有评审')
  const tie = ['prompts/d.md', 'prompts/b.md', 'prompts/c.md']
  tie.forEach((path, i) => {
    put(path, '# 排序' + i + '\n\n正文 评审 codex 片段')
    fs.utimesSync(file(path), 1600000000, 1600000000 + Number(i === 0))
  })
  const before = snapshot(prompt)
  await refresh(p)
  await nav(p, '全部资产')
  await query.fill('评审 codex')
  assert.deepEqual(await paths(p), [prompt, ...tie])
  assert.equal(await entry(p, prompt).locator('b mark').textContent(), '评审')
  assert((await entry(p, prompt).innerText()).includes('工具 · Codex'))
  assert((await entry(p, tie[0]).innerText()).includes('评审 codex 片段'))
  for (const term of ['C++', '{{name}}']) {
    await query.fill(term)
    assert.deepEqual(await paths(p), [prompt])
    await text(entry(p, prompt).locator('.matches'), term)
    assert.equal(await entry(p, prompt).locator('img').count(), 0)
  }
  await p.locator('article').getByTitle('复制提示词').click()
  assert.equal(await clip(p), block)
  await open(prompt)
  await text(r.locator('.jumps'), '验收')
  await click(r, '复制提示词')
  assert.equal(await clip(p), block)
  assert.deepEqual(snapshot(prompt), before)
  await query.fill('')
  await open(oldCase)
  await click(r, '复制全文')
  assert.equal(await clip(p), '全库词')
  put('prompts/后备.md', '# 后备' + code('第一段') + code('第二段'))
  put('prompts/无块.md', '提示说明')
  await refresh(p)
  await open('prompts/后备.md')
  await click(r, '复制提示词')
  assert.equal(await clip(p), '第一段')
  await open('prompts/无块.md')
  await click(r, '复制全文')
  assert.equal(await clip(p), '提示说明')
  await open(oldCase)
  await p.evaluate(() =>
    Object.defineProperty(navigator.clipboard, 'writeText', {
      value: async () => {
        throw Error('Denied')
      },
    }),
  )
  await click(r, '复制全文')
  await text(p, '请手动复制')
  assert.equal(await label(p, '手动复制').inputValue(), '全库词')
  assert.equal(await p.locator('.toast').filter({ hasText: '已复制' }).count(), 0)
})
check('09-10-11', async ({ p, go, r, put, open, snapshot, list }) => {
  const filler = '段落。\n\n'.repeat(32)
  const links =
    '[提示词](../../prompts/学习研究/讲解.md) [丢失](gone.md) [越界](../../../private/secret.md) [坏锚](#坏锚)'
  put(
    sop,
    '# 测试流程\n\n## 步骤\n\n' +
      filler +
      '## 步骤\n\n' +
      links +
      '\n\n' +
      filler +
      '## 验收\n\n- [ ] 检查\n',
  )
  put(prompt, '# 讲解\n\n## 什么时候用\n\n说明')
  put(
    oldCase,
    '# 案例\n\n## 尝试\n\n先失败后成功\n\n## 结果\n\n判断依据 [前往原则](../principles/判断.md)',
  )
  put(
    'principles/判断.md',
    '# 判断\n\n## 适用条件\n\n背景\n\n## 反例\n\n[参考案例](../cases/旧文.md)',
  )
  put(tool, '# 工具\n\n## 环境\n\n## 操作\n\n![旧图](../../assets/old.gif)\n\n## 排错')
  put('assets/old.gif', Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64'))
  put(source, '一句短文')
  for (let i = 0; i < 45; i++)
    put(
      'sop/软件研发/' + i + '.md',
      '# 测试 ' +
        i +
        '\n\n~~~\n' +
        'w'.repeat(340) +
        '\n~~~\n\n|列|宽|\n|---|---|\n|1|' +
        'X'.repeat(220) +
        '|',
    )
  const original = snapshot(sop)
  await go()
  await nav(p, 'SOP')
  await input(p, '当前列表内搜索', '测试')
  await open(sop)
  const sep = p.getByRole('separator', { name: '调整列表宽度' })
  const width = async () => Number(await sep.getAttribute('aria-valuenow'))
  assert.equal(await width(), 320)
  await sep.press('ArrowRight')
  assert.equal(await width(), 340)
  const box = await sep.boundingBox()
  await p.mouse.move(box.x + 3, box.y + 12)
  await p.mouse.down()
  await p.mouse.move(box.x + 50, box.y + 12)
  await p.mouse.up()
  assert((await width()) > 360)
  await sep.press('Home')
  await click(p, '切换侧栏')
  await click(r, '沉浸阅读')
  assert(!(await list.isVisible()))
  await click(r, '退出沉浸')
  assert.equal(await width(), 320)
  await click(r, '目录')
  await r.locator('.outline').getByText('步骤').nth(1).click()
  const top = () => p.locator('.paper').evaluate((el) => el.scrollTop)
  const step = await top()
  assert(step > 800)
  for (const name of ['丢失', '越界', '坏锚']) {
    await click(r, name)
    await p
      .locator('.toast')
      .getByText(/目标不可用/)
      .waitFor()
    assert.equal(await top(), step)
    await text(r, sop)
  }
  await click(r, '提示词')
  await text(r, prompt)
  await click(r, '后退')
  assert.equal(await top(), step)
  await click(r, '前进')
  await text(r, prompt)
  assert.equal(await list.locator('.current .entry').getAttribute('data-path'), sop)
  await click(r, '后退')
  assert(!(await r.locator('input[type=checkbox]').isChecked()))
  assert.deepEqual(snapshot(sop), original)
  await click(p, '切换侧栏')
  await nav(p, '全部资产')
  await open(tool)
  await p.waitForFunction(() => document.querySelector('.paper img')?.naturalWidth === 1)
  assert.deepEqual(await r.locator('.jumps button').allTextContents(), ['环境', '操作', '排错'])
  await open(oldCase)
  await text(r, '先失败后成功')
  await click(r, '前往原则')
  assert.deepEqual(await r.locator('.jumps button').allTextContents(), ['适用条件', '反例'])
  await click(r, '参考案例')
  await text(r, oldCase)
  await nav(p, '收件箱')
  await open(source)
  await click(r, '复制全文')
  assert.equal(await clip(p), '一句短文')
  await click(r, '编辑')
  assert.equal(await label(p, '正文').inputValue(), '一句短文')
  await click(p.locator('dialog'), '关闭')
  await nav(p, 'SOP')
  await input(p, '当前列表内搜索', '测试')
  const observations = []
  for (const w of [1440, 1021, 1020, 1019, 721, 720, 719, 375]) {
    await p.setViewportSize({ width: w, height: 850 })
    const path = 'sop/软件研发/20.md'
    await entry(p, path).evaluate((e) => e.scrollIntoView({ block: 'center' }))
    const scroll = await list.evaluate((e) => e.scrollTop)
    await open(path)
    const result = await p.evaluate(() => {
      const scrollable = [...document.querySelectorAll('.paper pre,.scrollTable')].map((e) => {
        e.scrollLeft = 40
        return e.scrollLeft
      })
      return [
        document.documentElement.scrollWidth,
        scrollable,
        document.querySelector('.reading').clientWidth,
      ]
    })
    assert.equal(result[0], w)
    assert.deepEqual(result[1], [40, 40])
    if (w <= 720) assert(result[2] >= w - 2)
    await click(r, '返回列表')
    await p.waitForFunction((target) => document.activeElement?.dataset?.path === target, path)
    assert.equal(await label(p, '当前列表内搜索').inputValue(), '测试')
    const after = await list.evaluate((e) => e.scrollTop)
    observations.push([w, result[2], scroll, after])
    console.log('TC-10 viewport, reading width, scroll before/after', observations.at(-1))
  }
  assert(observations.every(([, , a, b]) => Math.abs(a - b) <= 2))
})
check('13', async ({ p, d, r, list, put, file, open, go }) => {
  put(sop, meta({ tags: ['旧标签'] }) + '# 旧标题')
  put('assets/test.png', tinyPNG)
  await go()
  await nav(p, 'SOP')
  await label(p, '标签筛选').selectOption('旧标签')
  await open(sop)
  await click(r, '编辑')
  const raw =
    '# 新标题\n\n|字段|值|\n|---|---|\n|a|b|\n\n[链接](../其他.md)\n\n![本地](../../assets/test.png)\n\n![远端](https://blocked.invalid/assets.png)\n\n<script>document.title="EXECUTED"</script>\n\n~~~\necho {{name}}\n~~~'
  await input(d, '正文', meta({ tags: ['旧标签'] }) + raw)
  await input(d, '标签', '新标签')
  assert((await d.locator('textarea').isVisible()) && (await d.locator('.proof').isVisible()))
  await p.waitForFunction(() => document.querySelector('dialog .proof img')?.naturalWidth === 1)
  await text(d.locator('.proof'), '链接')
  assert.equal(await d.locator('.proof td').count(), 2)
  assert.equal(await d.locator('.proof img').count(), 1)
  assert.equal(await d.locator('.proof script').count(), 0)
  assert.notEqual(await p.title(), 'EXECUTED')
  await p.setViewportSize({ width: 375, height: 812 })
  await click(d, '预览')
  await text(d.locator('.proof'), '新标题')
  await click(d, '编辑')
  const body = label(d, '正文')
  assert.equal(await body.inputValue(), meta({ tags: ['新标签'] }) + raw)
  await body.press('Control+Enter')
  await d.waitFor({ state: 'hidden' })
  await r.getByText(/此条目不在当前结果中/).waitFor()
  assert.equal(read(file(sop)), meta({ tags: ['新标签'] }) + raw)
  await click(r, '返回列表')
  await text(list, '没有符合条件的条目')
  assert.equal(await list.locator('.chips button').count(), 1)
})
async function paste(page, type, kind = 'valid') {
  await label(page.locator('dialog'), '正文').evaluate(
    async (el, { type, kind }) => {
      const canvas = document.createElement('canvas')
      canvas.width = 8
      canvas.height = 5
      const blob =
        kind === 'valid'
          ? await new Promise((res) => canvas.toBlob(res, type))
          : new Uint8Array(kind === 'large' ? 4194305 : 16)
      const data = new DataTransfer()
      data.items.add(new File([blob], 'private-screenshot-secret.png', { type }))
      el.setSelectionRange(2, 2)
      el.dispatchEvent(
        new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }),
      )
    },
    { type, kind },
  )
}
const previewImage = (page) =>
  page.waitForFunction(() => document.querySelector('dialog img')?.naturalWidth === 8)
const restored = (page, name) => page.locator('.draftList button').filter({ hasText: name }).click()
const focus = (page) => page.evaluate(() => window.dispatchEvent(new Event('focus')))
const startNote = async (page) => {
  await click(page, '新建资产')
  await page.locator('dialog .tile').filter({ hasText: 'SOP' }).click()
}
check('14-15', async ({ p, d, r, put, file, ctx, go, start, origin, api, open, snapshot }) => {
  put(source, '源材料')
  const before = snapshot(source)
  const q = await ctx.newPage()
  await go(p)
  await go(q)
  const port = Number(new URL(origin).port)
  for (const [idx, page] of [p, q].entries()) {
    await open(source, page)
    await click(split(page), '整理为…')
    await click(split(page), 'SOP')
    const form = page.locator('dialog')
    await input(form, '标题', '草稿' + idx)
    await input(form, '存放目录', '归档' + idx)
    await input(form, '正文', '之前之后' + idx)
    await form.getByText(/脱敏/).waitFor()
    await paste(page, idx ? 'image/jpeg' : 'image/png')
    await previewImage(page)
    assert.match(await label(form, '正文').inputValue(), /^之前!\[图片\].+之后/)
    await input(form, '标签', '标签' + idx)
    await input(form, '存放目录', '归档' + idx + '/子目录')
  }
  for (const page of [p, q]) await text(page.locator('dialog'), '草稿已暂存')
  await start(undefined, port)
  for (const page of [p, q]) {
    await page.reload()
    await page.locator('.metrics').waitFor()
    assert.deepEqual(await paths(page), [source])
  }
  assert.equal((await api('drafts')).length, 2)
  assert.deepEqual(fs.readdirSync(file('assets')), [])
  for (const [i, page] of [p, q].entries()) {
    await page.bringToFront()
    await page.reload()
    await restored(page, '草稿' + i)
    const form = page.locator('dialog')
    assert.equal(await label(form, '标题').inputValue(), '草稿' + i)
    assert.equal(await label(form, '存放目录').inputValue(), '归档' + i + '/子目录')
    assert.equal(await label(form, '标签').inputValue(), '标签' + i)
    assert((await label(form, '正文').inputValue()).includes('之后' + i))
    await text(form, '源材料')
    await click(form, '预览')
    await previewImage(page)
    if (!i) {
      await save(form)
      const final = 'sop/归档0/子目录/草稿0.md'
      await text(split(page), final)
      await page.waitForFunction(() => document.querySelector('.reading img')?.naturalWidth === 8)
      const raw = read(file(final))
      assert.match(raw, /!\[图片\]\(\.\.\/\.\.\/\.\.\/assets\/[0-9a-f-]+\.png\)/)
      assert(!/draft-image|private-screenshot|Users|file:/.test(raw))
      assert.equal((await api('drafts')).length, 1)
    } else await discard(page)
  }
  assert.deepEqual(await api('drafts'), [])
  assert.deepEqual(snapshot(source), before)
  await q.close()
  await p.bringToFront()
  await startNote(p)
  await input(d, '标题', '移除')
  await input(d, '正文', '删除图片')
  await text(d, '草稿已暂存')
  assert.equal((await api('drafts')).length, 1)
  await paste(p, 'image/webp')
  await previewImage(p)
  await input(d, '正文', '图片已移除')
  await paste(p, 'image/svg+xml', 'bad')
  await d.getByRole('alert').getByText(/4 MiB/).waitFor()
  await paste(p, 'image/png', 'bad')
  await d.getByRole('alert').getByText(/损坏/).waitFor()
  await paste(p, 'image/png', 'large')
  await d.getByRole('alert').getByText(/4 MiB/).waitFor()
  await input(d, '正文', '仍可继续编辑')
  await save(d)
  await text(r, '仍可继续编辑')
  assert.equal(fs.readdirSync(file('assets')).length, 1)
})
check('14-interrupt', async ({ p, d, go, start, origin, stop, api }) => {
  await go()
  await click(p, '快速记录')
  await input(d, '标题', '临时')
  await input(d, '正文', '旧版本')
  await text(d, '草稿已暂存')
  await stop()
  await input(d, '正文', '更新未暂存')
  await text(d, '暂存失败')
  await click(d, '关闭')
  await click(d, '继续编辑')
  await click(d, '复制草稿')
  assert((await clip(p)).includes('更新未暂存'))
  await start(undefined, Number(new URL(origin).port))
  const [ref] = await api('drafts')
  const loadText = async () => (await api('drafts/' + ref.id)).fields.text
  assert.equal(await loadText(), '旧版本')
  await click(d, '重试暂存')
  await text(d, '草稿已暂存')
  assert.equal(await loadText(), '更新未暂存')
  await discard(p)
})
check('17', async ({ p, d, r, put, file, go, open }) => {
  put(sop, '# 版本A')
  await go()
  await open(sop)
  await click(r, '编辑')
  await input(d, '正文', '草稿B')
  await text(d, '草稿已暂存')
  put(sop, '磁盘C')
  await click(d, '保存')
  await text(d, '磁盘C')
  assert.equal(read(file(sop)), '磁盘C')
  await click(d, '复制草稿')
  assert.equal(await clip(p), '草稿B')
  await click(d, '保留草稿退出')
  await p.reload()
  await restored(p, '版本A')
  await text(d, '磁盘C')
  assert.equal(await label(d, '正文').inputValue(), '草稿B')
  await click(d, '以磁盘版为基准手动合并')
  await input(d, '正文', '草稿B合并磁盘C')
  assert.equal(read(file(sop)), '磁盘C')
  put(sop, '磁盘D')
  await click(d, '保存')
  await text(d, '磁盘D')
  assert.equal(read(file(sop)), '磁盘D')
  await click(d, '以磁盘版为基准手动合并')
  await input(d, '正文', '草稿B合并磁盘D')
  await save(d)
  await text(r, '草稿B合并磁盘D')
  assert.equal(read(file(sop)), '草稿B合并磁盘D')
  await click(r, '编辑')
  await input(d, '正文', '版本E')
  fs.renameSync(file(sop), file('sop/移动.md'))
  await click(d, '保存')
  await d.getByText(/原路径已移走/).waitFor()
  await click(d, '另存为')
  await input(d, '标题', '新目标')
  await save(d)
  assert(!fs.existsSync(file(sop)))
  assert.equal(read(file('sop/软件研发/新目标.md')), '版本E')
  assert.equal(read(file('sop/移动.md')), '草稿B合并磁盘D')
})
check('16', async ({ p, d, r, api, put, file, go, open, snapshot }) => {
  put(sop, '原文不动')
  const before = snapshot(sop)
  await go()
  await open(sop)
  await click(r, '编辑')
  await paste(p, 'image/png')
  await previewImage(p)
  for (const folder of ['assets', 'sop/软件研发']) {
    const dir = file(folder)
    const mode = fs.statSync(dir).mode & 0o777
    fs.chmodSync(dir, 0o500)
    try {
      const response = p.waitForResponse((res) => res.url().endsWith('/api/save'))
      await click(d, '保存')
      assert.equal((await response).status(), 500)
      await d
        .getByRole('alert')
        .filter({ hasText: folder === 'assets' ? /失败/ : /重试会复用附件/ })
        .waitFor()
    } finally {
      fs.chmodSync(dir, mode)
    }
    assert.deepEqual(snapshot(sop), before)
    assert.equal((await api('drafts')).length, 1)
    assert.equal(fs.readdirSync(file('assets')).length, folder === 'assets' ? 0 : 1)
  }
  const prior = fs.readdirSync(file('assets'))
  await save(d)
  await p.waitForFunction(() => document.querySelector('.reading img')?.naturalWidth === 8)
  assert.deepEqual(fs.readdirSync(file('assets')), prior)
  assert(read(file(sop)).includes('../../assets/' + prior[0]))
  assert.deepEqual(await api('drafts'), [])
})
check('21', async ({ p, r, d, api, go, put, file, open, list, origin, start, stop }) => {
  put(sop, '# 旧版本\n\n旧信息')
  await go()
  await nav(p, 'SOP')
  await open(sop)
  put(sop, '# 新版本\n\n新信息')
  put('sop/第二.md', '新增')
  const t = performance.now()
  await focus(p)
  await text(r, '新信息')
  await text(list, '新版本')
  assert.equal(await list.locator('.entry').count(), 2)
  console.log(
    'TC-22 synthetic window.focus through updated DOM ms',
    Math.round(performance.now() - t),
  )
  await stop()
  await p.getByTitle('刷新资料库').click()
  await p
    .getByRole('alert')
    .getByText(/当前内容可能已过期/)
    .waitFor()
  await text(r, '新信息')
  await start(undefined, Number(new URL(origin).port))
  await click(p, '重试')
  await p.getByRole('alert').waitFor({ state: 'hidden' })
  let resume, ready, finished
  const waiting = new Promise((resolve) => (resume = resolve))
  const pending = new Promise((resolve) => (ready = resolve))
  const done = new Promise((resolve) => (finished = resolve))
  let first = true
  await p.route('**/api/library', async (route) => {
    if (!first) return route.continue()
    first = false
    const response = await route.fetch()
    ready()
    await waiting
    await route.fulfill({ response })
    finished()
  })
  put(sop, '# 延迟版本')
  await focus(p)
  await Promise.race([
    pending,
    delay(3500).then(() => {
      throw Error('no focus request')
    }),
  ])
  put(sop, '# 最新版本')
  await refresh(p)
  await text(r, '最新版本')
  resume()
  await Promise.race([
    done,
    delay(3500).then(() => {
      throw Error('missing delayed response')
    }),
  ])
  await delay(120)
  await text(r, '最新版本')
  await text(list, '最新版本')
  await p.unroute('**/api/library')
  await click(r, '编辑')
  await input(d, '正文', '未提交的草稿')
  await stop()
  await focus(p)
  await d.getByText(/当前内容可能已过期/).waitFor()
  assert.equal(await label(d, '正文').inputValue(), '未提交的草稿')
  await start(undefined, Number(new URL(origin).port))
  await click(d, '重试读取')
  await d.getByText(/当前内容可能已过期/).waitFor({ state: 'hidden' })
  put(sop, '# 另一次更新')
  await focus(p)
  await text(d, '# 另一次更新')
  assert.equal(await label(d, '正文').inputValue(), '未提交的草稿')
  await click(d, '保存')
  await text(d, '文件已变化，请先处理版本冲突。')
  assert.equal(read(file(sop)), '# 另一次更新')
  await discard(p)
  fs.renameSync(file(sop), file('cases-moved.md'))
  await focus(p)
  await r
    .getByRole('alert')
    .filter({ hasText: /文件已移走/ })
    .waitFor()
  assert.deepEqual(await paths(p), ['sop/第二.md'])
  await click(r.locator('.paper'), '返回列表')
  await r.waitFor({ state: 'hidden' })
})
check('07-restore-scroll', async ({ p, go, list, put }) => {
  for (let i = 0; i < 30; i++) put('sop/软件研发/' + i + '.md', '# 长列表' + i)
  await go()
  await nav(p, 'SOP')
  await label(p, '场景筛选').selectOption('软件研发')
  await list.evaluate((el) => (el.scrollTop = 730))
  const before = await list.evaluate((el) => el.scrollTop)
  assert.equal(before, 730)
  await p.keyboard.press('Meta+k')
  await label(p, '搜索全部内容').fill('长列表2')
  await click(p, '退出全库搜索')
  await p.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  )
  assert.equal(await list.evaluate((el) => el.scrollTop), before)
})
check('05-14-preflight', async ({ p, d, r, put, file, api, go, open, snapshot }) => {
  put(source, '原记录旧版')
  await go()
  await open(source)
  await click(r, '整理为…')
  await click(r, 'SOP')
  await input(d, '标题', '主线')
  await input(d, '正文', '保留整理草稿')
  await paste(p, 'image/png')
  await previewImage(p)
  put(source, '原记录新版')
  const updated = snapshot(source)
  const response = p.waitForResponse((res) => res.url().endsWith('/api/save'))
  await click(d, '保存')
  assert.equal((await response).status(), 409)
  await click(d, '载入最新原文核对')
  await text(d, '原记录新版')
  assert(!fs.existsSync(file(sop)))
  assert.deepEqual(fs.readdirSync(file('assets')), [])
  await text(d, '草稿已暂存')
  const [draft] = await api('drafts')
  const dir = '.playbook/drafts/' + draft.id
  put(dir + '/unknown.txt', '人工检查')
  const before = () =>
    fs
      .readdirSync(file(dir))
      .sort()
      .map((path) => [path, snapshot(dir + '/' + path)])
  const existing = before()
  assert.equal(existing.length, 3)
  accept(p)
  await click(d, '放弃草稿')
  await d.getByText(/未知文件/).waitFor()
  assert.deepEqual(before(), existing)
  await save(d)
  await p
    .locator('.toast')
    .filter({ hasText: /已保存，草稿未能清理/ })
    .waitFor()
  await text(r, sop)
  assert.equal(fs.readdirSync(file('assets')).length, 1)
  assert.equal((await api('drafts')).length, 1)
  assert.deepEqual(
    before().map(([path]) => path),
    existing.map(([path]) => path),
  )
  assert.deepEqual(snapshot(source), updated)
})
try {
  const selected = tests.filter(
    (test) => !process.argv[2] || new RegExp(process.argv[2]).test(test.id),
  )
  assert(selected.length, 'Unknown test group')
  for (const test of selected) await run(test)
  console.log('Final web digest', version())
} finally {
  await browser.close()
}
