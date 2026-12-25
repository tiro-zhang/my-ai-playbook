// Real file operations in a disposable library. Never access the user's clipboard or notes.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { chromium } from 'playwright'
import sharp from 'sharp'
import { app } from '../server/main.mjs'
import { library } from '../server/library.mjs'
import { inspect, setFields, relative } from '../shared/markdown.mjs'
import { materialSection } from '../shared/materials.mjs'

const dir = fs.mkdtempSync(join(tmpdir(), 'playbook-live-test-'))
const shots = fs.mkdtempSync(join(tmpdir(), 'playbook-live-shots-'))
console.log('screenshots', shots)
fs.cpSync(new URL('../../templates', import.meta.url), join(dir, 'templates'), { recursive: true })
for (const path of ['prompts/编程开发', 'sop/软件研发', 'tools/Codex'])
  fs.mkdirSync(join(dir, path), { recursive: true })
const db = library(dir)
const file = (path) => fs.readFileSync(join(dir, path), 'utf8')
const home = fs.mkdtempSync(join(dir, '.test-home-'))
const server = app(dir, { home })
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const base = 'http://127.0.0.1:' + server.address().port
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--disable-gpu', '--window-size=1700,1400'],
})
const errors = []
async function setup(options = {}) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 960 },
    reducedMotion: 'reduce',
    ...options,
  })
  const page = await context.newPage()
  page.setDefaultTimeout(4500)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (!r.url().startsWith(base + '/')) errors.push('external request ' + r.url())
  })
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text) => {
          if (window.rejectCopy) throw Error('disabled')
          window.copied = text
        },
      },
    })
  })
  await page.goto(base)
  await page.locator('.jot').waitFor()
  return page
}
function controls(p) {
  const dialog = p.locator('dialog[open]').last()
  const reader = p.locator('.reading')
  const btn = (name, r = p) => r.getByRole('button', { name, exact: true })
  const click = (name, r) => btn(name, r).click()
  const field = (name, r = p) => r.getByLabel(name, { exact: true })
  const heading = (name, r = p) => r.getByRole('heading', { name, exact: true }).waitFor()
  const result = (title) => p.locator('.result-set .entry').filter({ hasText: title }).first()
  const choose = async (kind) => {
    await dialog.locator('.tile').filter({ hasText: kind }).click()
    await field('标题', dialog).waitFor()
  }
  const copied = () => p.evaluate(() => window.copied)
  const snap = async (name) => {
    await p.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
    await p.screenshot({ path: join(shots, name + '.png'), animations: 'disabled' })
    assert.deepEqual(await overflow(p), [])
  }
  return { dialog, reader, btn, click, field, heading, result, choose, copied, snap }
}
async function overflow(p) {
  return p.evaluate((width) => {
    const issues = []
    if (innerWidth !== width) issues.push('Unexpected zoom ' + innerWidth + ' vs ' + width)
    for (const el of document.querySelectorAll(
      'html,dialog[open],.paper,.listing,.quick-actions,.home-content,.reading,.asset-fields,.jot,.proof,.topline',
    )) {
      if (el.scrollWidth > el.clientWidth + 1)
        issues.push(el.className + ' +' + (el.scrollWidth - el.clientWidth))
    }
    return issues
  }, p.viewportSize().width)
}

async function createCombination(name, note) {
  const data = db.list()
  const current = data.notes.find((n) => n.path === note.path)
  const libraryId = encodeURIComponent(data.libraryId)
  const list = await fetch(base + '/api/combinations/list?libraryId=' + libraryId).then((r) =>
    r.json(),
  )
  const response = await fetch(base + '/api/combinations/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', origin: base },
    body: JSON.stringify({
      libraryId: data.libraryId,
      revision: list.revision,
      item: {
        scene: '软件研发',
        name,
        materials: [
          {
            path: current.path,
            version: current.copyRevision ?? current.revision,
            generation: current.generation ?? 0,
          },
        ],
        companions: [],
      },
    }),
  })
  const result = await response.json()
  assert.equal(response.status, 200, JSON.stringify(result))
  return result.items.find((item) => item.name === name)
}

async function setFavorite(note, active) {
  const current = db.list().notes.find((n) => n.path === note.path)
  const response = await fetch(base + '/api/favorite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', origin: base },
    body: JSON.stringify({ path: current.path, active, revision: current.revision }),
  })
  const result = await response.json()
  assert.equal(response.status, 200, JSON.stringify(result))
}

async function captureAndCreate(p) {
  const { dialog, reader, click, field, heading, choose, copied, snap } = controls(p)
  const raw = '把检查回退责任人加进评审。\n先核对证据，再确认遗漏的条件。'
  await heading('从一次有用的实践开始')
  assert.equal(db.list().notes.length, 0)
  assert(!fs.existsSync(join(dir, '.playbook')))
  await snap('empty')
  await field('随手记内容').fill(raw)
  await p.locator('.jot').getByText('草稿已暂存', { exact: true }).waitFor()
  assert.equal(db.list().notes.length, 0)
  assert.equal(db.drafts.list().length, 1)
  await click('资产库', p.locator('nav'))
  await click('工作台')
  assert.equal(await field('随手记内容').inputValue(), raw)
  await click('存入并交给 Codex')
  await heading('交给 Codex 整理')
  const notes = db.list().notes
  assert.equal(notes.length, 1)
  const original = notes[0]
  assert.match(original.path, /^inbox\/随手记-.*\.md$/)
  assert.equal(db.drafts.list().length, 0)
  assert(original.content.endsWith(raw))
  const request = field('整理请求', dialog)
  assert((await request.inputValue()).includes(original.path))
  assert(!(await request.inputValue()).includes('核对证据'))
  await field('目标类型').selectOption('prompts')
  await field('附上这篇内容，我已确认完成脱敏').check()
  await click('复制请求')
  assert((await copied()).endsWith(original.content))
  await field('附上这篇内容，我已确认完成脱敏').uncheck()
  await request.fill('手动调整')
  p.once('dialog', (d) => d.dismiss())
  await field('目标类型').selectOption('sop')
  assert.equal(await request.inputValue(), '手动调整')
  await click('取消')
  await heading('把检查回退责任人加进评审')
  assert.equal(await field('随手记内容').inputValue(), '')
  await click('整理成资产')
  await choose('提示词')
  await field('标题').fill('技术方案评审')
  await field('一句话概括').fill('先检查边界条件，再找遗漏的恢复路径。')
  await click('软件研发', dialog)
  await field('工具').fill('Codex，同步工具，codex')
  await field('标签').fill('回退，评审')
  const prompt = '重点检查{{关注点}}，回到{{材料}}找证据，再核实{{关注点}}。\n```js\n// 示例\n```'
  await field('提示词内容').fill(prompt)
  await click('引用到正文')
  await click('源码', dialog)
  assert.match(await dialog.locator('.proof pre').innerText(), /收件箱原文/)
  await snap('guided')
  await dialog.getByText('草稿已暂存', { exact: true }).waitFor()
  await p.reload()
  await p.locator('.continue-work button').filter({ hasText: '技术方案评审' }).click()
  assert.equal(await field('提示词内容').inputValue(), prompt)
  assert.match(await field('正文', dialog).inputValue(), /核对证据/)
  await click('保存', dialog)
  await heading('技术方案评审', reader)
  const n = db.list().notes.find((x) => x.path.startsWith('prompts/'))
  assert.equal(n.info.prompt, prompt)
  assert.deepEqual(n.info.scenes, ['软件研发'])
  assert.deepEqual(n.info.tools, ['Codex', '同步工具'])
  assert.deepEqual(n.info.sources, [original.path])
  assert.equal(file(original.path), original.content)
  await click('加入收藏', reader)
  await reader.getByTitle('取消收藏').waitFor()
  await click('收件箱原文', reader)
  await heading('把检查回退责任人加进评审', reader)
  await click('后退', reader)
  await heading('技术方案评审', reader)
  await click('前进', reader)
  await click('技术方案评审', reader)
  await click('返回列表', reader)
  await heading('常用资产')
  await p.locator('.common-assets .asset-card').filter({ hasText: '技术方案评审' }).waitFor()
  assert.equal(await p.locator('.pending-row').count(), 0)
  assert.equal(await p.locator('.pending').count(), 0)
  assert(await p.locator('nav').getByRole('button', { name: '收件箱', exact: true }).isVisible())
  console.log('✓ 随手记、草稿、Codex 请求、表单恢复、引用、回链、前进和后退')
  await click('填入变量')
  assert.equal(await dialog.locator('textarea').count(), 2)
  await field('关注点').fill('失败恢复 $&')
  assert.equal(await dialog.locator('.waiting').innerText(), '{{材料}}')
  await field('材料').fill('仅用于本次复用的内容')
  await click('复制提示词', dialog)
  const expected = prompt
    .replaceAll('{{关注点}}', () => '失败恢复 $&')
    .replace('{{材料}}', '仅用于本次复用的内容')
  assert.equal(await copied(), expected)
  assert.equal(
    await p.evaluate(() =>
      Object.values(localStorage).some((v) => v.includes('仅用于本次复用的内容')),
    ),
    false,
  )
  await p.evaluate(() => (window.rejectCopy = true))
  await click('复制提示词', dialog)
  await heading('请手动复制')
  assert.equal(await field('手动复制', dialog).inputValue(), expected)
  await p.keyboard.press('Escape')
  await p.evaluate(() => (window.rejectCopy = false))
  await click('关闭预览')
  assert.equal(file(n.path), n.content)
  assert.equal(db.drafts.list().length, 0)
  console.log('✓ 重复变量、嵌套代码、拒绝剪贴板、原模板和变量隐私')
  return n
}

try {
  const p = await setup()
  const note = await captureAndCreate(p)
  await progressAndSearch(p, note)
  await combinationVisits(p, note)
  await touchAndLayout()
  await imageAndQuote(p)
  await localDrafts(p)
  await limitedStorage()
  await homeActions()
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  server.close()
  fs.rmSync(dir, { recursive: true, force: true })
}

async function progressAndSearch(p, n) {
  const { click, reader, dialog, field, heading, result, btn, choose, snap } = controls(p)
  await click('新建资产')
  await choose('SOP')
  await field('标题').fill('每周工作复盘')
  await field('场景').fill('软件研发, 个人生产力')
  await field('工具').fill('Codex')
  await field('标签').fill('周报')
  await click('保存', dialog)
  await dialog.getByText('请填写至少一个操作步骤。').waitFor()
  await field('操作步骤').fill('1. 核对目标\n- [ ] 对齐时间\n记录下周优先项')
  await field('复用文本（选填）').fill('按{{工作记录}}归类')
  await field('正文', dialog).fill('仅用于周报')
  await click('保存', dialog)
  await heading('每周工作复盘', reader)
  const sop = db.list().notes.find((x) => x.path.startsWith('sop/'))
  assert.equal(sop.path, 'sop/软件研发/每周工作复盘.md')
  assert.deepEqual(sop.reuse.steps, ['核对目标', '对齐时间', '记录下周优先项'])
  await click('加入收藏', reader)
  await reader.getByTitle('取消收藏').waitFor()
  await p.locator('.steps input').first().check()
  assert.equal(await p.getByRole('progressbar').getAttribute('value'), '1')
  await p.reload()
  await heading('每周工作复盘', reader)
  assert(await p.locator('.steps input').first().isChecked())
  assert.equal(file(sop.path), sop.content)
  assert(
    !(await p.evaluate(() =>
      Object.values(localStorage).some((v) => v.includes('记录下周优先项')),
    )),
  )
  await click('工作台')
  await p.locator('.continue-work').getByText('SOP · 已完成 1 / 3 步', { exact: true }).waitFor()
  await click('继续执行「每周工作复盘」', p.locator('.continue-work'))
  await p.locator('.steps').waitFor()
  await snap('sop')
  await click('填入变量', reader)
  await field('工作记录').fill('自定义样本')
  await click('复制复用文本')
  assert.equal(await p.evaluate(() => window.copied), '按自定义样本归类')
  await click('关闭预览')
  const changed = setFields(file(sop.path), { tags: ['周报', '评审'] })
  fs.writeFileSync(join(dir, sop.path), changed)
  await click('刷新资料库')
  await reader.getByText('标签 · 评审').waitFor()
  assert(await p.locator('.steps input').first().isChecked())
  fs.writeFileSync(join(dir, sop.path), changed.replace('核对目标', '明确目标'))
  await click('刷新资料库')
  await reader.locator('.steps').getByText('明确目标', { exact: true }).waitFor()
  assert.equal(await p.locator('.steps input:checked').count(), 0)
  await p.locator('.steps input').last().check()
  await click('重置进度')
  assert.equal(await p.locator('.steps input:checked').count(), 0)
  await p.locator('.steps input').first().check()
  await click('工作台')
  console.log('✓ SOP 表单、进度续做、模板变量、步骤变更与分类修改')
  const q = field('搜索全部内容')
  await q.fill('评审 cOdEx')
  const titles = () => p.locator('.result-set .row-text b').allTextContents()
  assert.deepEqual(await titles(), ['技术方案评审', '每周工作复盘'])
  await q.press('Enter')
  await heading('搜索结果')
  assert.deepEqual(await titles(), ['技术方案评审', '每周工作复盘'])
  await field('场景筛选').selectOption('个人生产力')
  assert.deepEqual(await titles(), ['每周工作复盘'])
  await field('场景筛选').selectOption('软件研发')
  await field('工具筛选').selectOption('Codex')
  await field('标签筛选').selectOption('评审')
  assert.deepEqual(await titles(), ['技术方案评审', '每周工作复盘'])
  await field('类型筛选').selectOption('SOP')
  await result('每周工作复盘').click()
  await heading('每周工作复盘', reader)
  await p.goBack()
  await heading('搜索结果')
  assert.deepEqual(await titles(), ['每周工作复盘'])
  await p.goForward()
  await heading('每周工作复盘', reader)
  await click('返回列表', reader)
  await click('退出全库搜索')
  await heading('今天想复用什么经验？')
  assert.equal(await q.inputValue(), '评审 cOdEx')
  await click('清空搜索词')
  await click('资产库', p.locator('nav'))
  await field('当前列表内搜索').fill('周报')
  await field('场景筛选').selectOption('个人生产力')
  await result('每周工作复盘').click()
  const separator = p.getByRole('separator', { name: '调整列表宽度' })
  await separator.focus()
  await p.keyboard.press('ArrowRight')
  assert.equal(await separator.getAttribute('aria-valuenow'), '340')
  await p.keyboard.press('Home')
  assert.equal(await separator.getAttribute('aria-valuenow'), '320')
  await heading('资产分类')
  await click('切换侧栏')
  assert(!(await p.locator('.asset-index').isVisible()))
  await click('切换侧栏')
  await heading('资产分类')
  await snap('three-columns')
  await click('沉浸阅读', reader)
  assert(!(await p.locator('.asset-index').isVisible()))
  await p.keyboard.press('Meta+k')
  await heading('搜索结果')
  await field('搜索全部内容').fill('核对证据')
  assert((await titles()).includes('把检查回退责任人加进评审'))
  await p.keyboard.press('Escape')
  await heading('每周工作复盘', reader)
  assert(await btn('退出沉浸', reader).isVisible())
  await p.keyboard.press('Escape')
  await heading('资产分类')
  await click('切换侧栏')
  await click('返回列表', reader)
  assert.equal(await field('当前列表内搜索').inputValue(), '周报')
  assert.deepEqual(await titles(), ['每周工作复盘'])
  await click('工作台')
  await field('搜索全部内容').fill('{{关注点}}')
  assert.deepEqual(await titles(), [n.info.title])
  await field('搜索全部内容').fill('没有匹配 C++ [#]')
  await heading('没有符合条件的条目')
  await click('返回首页')
  await heading('常用资产')
  console.log('✓ 组合筛选、符号搜索、浏览器前后退、沉浸阅读、快捷搜索返回原位')
}

async function combinationVisits(p, note) {
  const first = await createCombination('首页组合甲', note)
  const second = await createCombination('首页组合乙', note)
  await p.reload()
  await p.locator('.jot').waitFor()
  const { dialog, click } = controls(p)
  const visited = () =>
    p.evaluate(() => {
      const key = Object.keys(localStorage).find((k) => k.startsWith('combination-visits-'))
      return key ? JSON.parse(localStorage.getItem(key)).map((item) => item.id) : []
    })
  await click('管理场景', p.locator('.hero'))
  await dialog.locator('[data-task-scene="软件研发"]').click()
  await dialog.locator('.task-open').filter({ hasText: first.name }).click()
  await dialog.getByRole('heading', { name: first.name, exact: true }).waitFor()
  assert.deepEqual(await visited(), [first.id])
  await click('返回', dialog)
  await click('返回', dialog)
  await click('完成')
  await p.locator('.home-content .entry').filter({ hasText: note.info.title }).first().click()
  await p.getByRole('region', { name: '所属任务组合' }).getByText(second.name, { exact: true }).click()
  await dialog.getByRole('heading', { name: second.name, exact: true }).waitFor()
  assert.deepEqual(await visited(), [second.id, first.id])
  await click('返回', dialog)
  await click('工作台', p.locator('nav'))
  await click('打开组合「' + second.name + '」', p.locator('.continue-work'))
  await dialog.getByRole('heading', { name: second.name, exact: true }).waitFor()
  await click('返回', dialog)
  await click('继续执行')
  const steps = p.locator('.steps input')
  for (let i = 0; i < (await steps.count()); i++) {
    if (!(await steps.nth(i).isChecked())) await steps.nth(i).check()
  }
  await click('工作台')
  assert.equal(await p.locator('.continue-work button').filter({ hasText: '每周工作复盘' }).count(), 0)
  await setFavorite(note, false)
  await setFavorite(db.list().notes.find((n) => n.path.startsWith('sop/')), false)
  await p.reload()
  await p.locator('.common-assets .asset-card').first().waitFor()
  assert.deepEqual(await p.locator('.common-assets .asset-card h3').allTextContents(), [
    '每周工作复盘',
    '技术方案评审',
  ])
  assert.equal(await p.locator('.first-star').count(), 0)
  console.log('✓ 组合入口、SOP 完成条件和无收藏时的最近使用回退')
}

async function touchAndLayout() {
  const p = await setup({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } })
  await p.evaluate((id) => {
    localStorage.setItem('combination-visits-' + id, JSON.stringify([{ id: 'missing', time: 1 }]))
  }, db.list().libraryId)
  await p.reload()
  await p.locator('.jot').waitFor()
  assert.equal(await p.locator('.continue-work').count(), 0)
  assert.deepEqual(await p.locator('.common-assets .asset-card h3').allTextContents(), [
    '每周工作复盘',
    '技术方案评审',
  ])
  assert.deepEqual(await p.locator('.history .tabs button').allTextContents(), ['最近更新'])
  assert.equal(await p.locator('.history .tabs button[aria-pressed="true"]').innerText(), '最近更新')
  const { click, reader, dialog, field, heading, choose, snap } = controls(p)
  async function widths(name) {
    for (const width of [
      320, 360, 375, 390, 680, 720, 721, 820, 821, 920, 921, 1020, 1280, 1440, 390,
    ]) {
      await p.setViewportSize({ width, height: 844 })
      const bad = await overflow(p)
      assert.deepEqual(bad, [], name + ' ' + width + 'px ' + bad.join(', '))
    }
    await snap('mobile-' + name)
  }
  await p.setViewportSize({ width: 1440, height: 844 })
  const heroBox = await p.locator('.hero').boundingBox()
  const commonBox = await p.locator('.common-assets').boundingBox()
  assert.ok(heroBox && heroBox.height < 220)
  assert.ok(commonBox && commonBox.y < 844)
  await snap('desktop-home')
  await widths('home')
  await click('开始执行')
  await heading('每周工作复盘', reader)
  await widths('read')
  await p.locator('.steps input').first().tap()
  assert.equal(await p.locator('.steps input:checked').count(), 1)
  await click('填入变量', reader)
  await field('工作记录').fill('手机端复盘')
  await widths('fill')
  await click('复制复用文本')
  assert.equal(await p.evaluate(() => window.copied), '按手机端复盘归类')
  await click('关闭预览')
  await click('返回列表', reader)
  await click('资产库', p.locator('nav'))
  await heading('资产库')
  assert.equal(await p.locator('.more-filters').isVisible(), false)
  assert.equal(await field('类型筛选').isVisible(), true)
  assert.equal(await field('工具筛选').isVisible(), true)
  await widths('library')
  await click('卡片视图')
  await widths('cards')
  await click('新建资产')
  await choose('SOP')
  await widths('edit')
  await click('关闭', dialog)
  await click('收件箱', p.locator('nav'))
  await widths('inbox')
  await p.context().close()
  console.log('✓ 触屏操作、执行清单、变量填充与 14 种窗口宽度')
}
async function imageAndQuote(p) {
  const { click, dialog, field, reader, heading, choose } = controls(p)
  const bytes = await sharp({ create: { width: 8, height: 4, channels: 3, background: '#123456' } })
    .png()
    .toBuffer()
  const jot = field('随手记内容')
  await jot.fill('截图记录\n\n')
  await jot.evaluate((el, bytes) => {
    const data = new DataTransfer()
    data.items.add(new File([new Uint8Array(bytes)], 'pasted.png', { type: 'image/png' }))
    el.setSelectionRange(el.value.length, el.value.length)
    el.dispatchEvent(
      new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }),
    )
  }, Array.from(bytes))
  const image = async (selector) =>
    p.waitForFunction((s) => document.querySelector(s)?.naturalWidth === 8, selector)
  await image('.jot .thumbs img')
  await click('展开快速记录')
  await image('dialog .thumbs img')
  assert.equal(db.drafts.list().length, 1)
  await field('标题', dialog).fill('配图笔记')
  await click('保存到收件箱')
  await heading('配图笔记', reader)
  await image('.paper .markdown img')
  const src = 'inbox/配图笔记.md',
    content = file(src)
  assert.doesNotMatch(content, /draft-image/)
  const asset = fs.readdirSync(join(dir, 'assets'))[0]
  assert(content.includes(relative(src, 'assets/' + asset)))
  assert.deepEqual(fs.readFileSync(join(dir, 'assets', asset)), bytes)
  await click('工作台')
  assert.equal(await p.locator('.pending-row').count(), 1)
  await p.locator('.pending').getByText('1', { exact: true }).waitFor()
  await click('整理「配图笔记」')
  await choose('工具经验')
  await field('存放目录', dialog).fill('Codex')
  await field('标题', dialog).fill('截图说明')
  await click('引用到正文')
  await image('dialog .proof img')
  await field('存放目录', dialog).fill('Codex/常用')
  await field('工具', dialog).fill('自定义工具')
  assert.equal(await field('存放目录', dialog).inputValue(), 'Codex/常用')
  await image('dialog .proof img')
  await click('保存', dialog)
  await heading('截图说明', reader)
  await image('.paper .markdown img')
  const target = 'tools/Codex/常用/截图说明.md'
  assert(file(target).includes(relative(target, 'assets/' + asset)))
  assert.deepEqual(inspect(target, file(target)).sources, [src])
  assert.equal(file(src), content)
  assert.equal(db.drafts.list().length, 0)
  await click('工作台')
  console.log('✓ 粘贴图片、展开编辑、暂存与发布、跨目录引用、同图复用')
}

async function localDrafts(p) {
  const { click, field, dialog } = controls(p)
  const count = db.list().notes.length
  await click('软件研发', p.locator('.hero'))
  await click('个人生产力', p.locator('.hero'))
  assert.equal(await p.locator('.hero [aria-pressed=true]').count(), 2)
  await click('全部场景')
  await field('随手记内容').fill('不准备保存的随手记')
  await p.locator('.jot').getByText('草稿已暂存', { exact: true }).waitFor()
  const other = await setup()
  const c = controls(other)
  await other.keyboard.press('n')
  await c.field('标题', c.dialog).fill('另一份草稿')
  await c.field('正文', c.dialog).fill('只留在草稿中')
  await c.click('保留草稿退出')
  await other.locator('.draftList button').filter({ hasText: '另一份草稿' }).waitFor()
  assert.equal(db.drafts.list().length, 2)
  await field('随手记内容').fill('')
  p.once('dialog', (d) => d.accept())
  await click('放弃草稿', p.locator('.jot'))
  await p.locator('.draftList button').filter({ hasText: '另一份草稿' }).waitFor()
  assert.deepEqual(
    db.drafts.list().map((d) => d.title),
    ['另一份草稿'],
  )
  await p.locator('.draftList button').filter({ hasText: '另一份草稿' }).click()
  await other.locator('.draftList button').filter({ hasText: '另一份草稿' }).click()
  await c.field('正文', c.dialog).fill('另一窗口的改动')
  await c.click('保留草稿退出')
  await c.dialog.waitFor({ state: 'hidden' })
  await field('正文', dialog).fill('本窗口的改动')
  await click('保存到收件箱', dialog)
  await dialog
    .getByText(/草稿已在其他窗口改变/)
    .first()
    .waitFor()
  assert.equal(await field('正文', dialog).inputValue(), '本窗口的改动')
  assert.equal(db.drafts.read(db.drafts.list()[0].id).fields.text, '另一窗口的改动')
  assert.equal(db.list().notes.length, count)
  await p.context().close()
  await other.locator('.draftList button').filter({ hasText: '另一份草稿' }).click()
  other.once('dialog', (d) => d.accept())
  await c.click('放弃草稿', c.dialog)
  await c.dialog.waitFor({ state: 'hidden' })
  assert.equal(db.drafts.list().length, 0)
  await c.heading('常用资产')
  await other.context().close()
  console.log('✓ 多场景切换、跨窗口草稿隔离、过期保存保护、清除单份草稿')
}
async function homeActions() {
  const ruleText = '首页规则内容。'
  const contextText = '首页上下文内容。'
  for (const path of ['rules/项目', 'contexts/项目', 'skills/home-actions', 'inbox'])
    fs.mkdirSync(join(dir, path), { recursive: true })
  const directPrompt = '直接粘贴使用的检查清单。'
  fs.writeFileSync(
    join(dir, 'prompts/编程开发/直接复制提示词.md'),
    '# 直接复制提示词\n\n## 可直接复制的提示词\n\n```text\n' + directPrompt + '\n```\n',
  )
  fs.writeFileSync(
    join(dir, 'rules/项目/首页规则.md'),
    '# 首页规则\n\n' + materialSection(ruleText),
  )
  fs.writeFileSync(
    join(dir, 'contexts/项目/首页上下文.md'),
    '# 首页上下文\n\n' + materialSection(contextText),
  )
  fs.writeFileSync(
    join(dir, 'skills/home-actions/SKILL.md'),
    '# 首页技能\n\n## 使用说明\n\n按说明使用。',
  )
  fs.writeFileSync(join(dir, 'inbox/首页待整理.md'), '# 首页待整理\n\n待处理。')
  const p = await setup()
  const { dialog, reader, click, field, heading, copied, snap } = controls(p)
  const common = (title) => p.locator('.common-assets .asset-card').filter({ hasText: title })
  const history = (title) => p.locator('.history .asset-row').filter({ hasText: title })
  const libRow = (title) => p.locator('.result-set .asset-row').filter({ hasText: title })
  const libCard = (title) => p.locator('.result-set .asset-card').filter({ hasText: title })
  await click('复制规则', common('首页规则'))
  await click('复制规则', dialog)
  await dialog.getByText('已复制', { exact: true }).waitFor()
  assert.equal(await copied(), ruleText)
  await click('完成', dialog)
  await click('复制上下文', common('首页上下文'))
  await click('复制上下文', dialog)
  await dialog.getByText('已复制', { exact: true }).waitFor()
  assert.equal(await copied(), contextText)
  await click('完成', dialog)
  await common('首页技能').getByRole('button', { name: '打开使用说明', exact: true }).waitFor()
  await click('打开使用说明「首页技能」', history('首页技能'))
  await heading('首页技能', reader)
  await click('返回列表', reader)
  await click('资产库', p.locator('nav'))
  // 桌面资产库列表视图分类型主动作与二级菜单
  await click('打开使用说明「首页技能」', libRow('首页技能'))
  await heading('首页技能', reader)
  await click('返回列表', reader)
  assert.equal(
    await libRow('首页技能').getByRole('button', { name: '复制入口源码「首页技能」', exact: true }).count(),
    0,
  )
  assert.equal(
    await libRow('首页技能').getByRole('button', { name: '收藏「首页技能」', exact: true }).count(),
    0,
  )
  await click('更多操作「首页技能」', libRow('首页技能'))
  await click('复制入口源码', libRow('首页技能').locator('.menu-options'))
  assert.equal(await copied(), '# 首页技能\n\n## 使用说明\n\n按说明使用。')
  await click('更多操作「首页技能」', libRow('首页技能'))
  await click('收藏', libRow('首页技能').locator('.menu-options'))
  await p.getByText('已加入收藏', { exact: true }).waitFor()
  await click('更多操作「首页技能」', libRow('首页技能'))
  await libRow('首页技能')
    .locator('.menu-options')
    .getByRole('button', { name: '取消收藏', exact: true })
    .waitFor()
  await p.keyboard.press('Escape')
  assert.equal(await libRow('首页技能').locator('.menu-options').count(), 0)
  assert.ok(
    await libRow('首页技能')
      .getByRole('button', { name: '更多操作「首页技能」', exact: true })
      .evaluate((el) => el === document.activeElement),
  )
  await click('填入变量「技术方案评审」', libRow('技术方案评审'))
  await field('关注点').fill('列表验证')
  await click('复制提示词', dialog)
  await dialog.getByText('已复制填入后的文本', { exact: true }).waitFor()
  assert.match(await copied(), /列表验证/)
  await click('关闭预览', dialog)
  assert.equal(
    await libRow('技术方案评审').getByRole('button', { name: '复制提示词「技术方案评审」', exact: true }).count(),
    0,
  )
  await click('更多操作「技术方案评审」', libRow('技术方案评审'))
  await click('复制提示词', libRow('技术方案评审').locator('.menu-options'))
  assert.match(await copied(), /重点检查\{\{关注点\}\}/)
  await click('复制提示词「直接复制提示词」', libRow('直接复制提示词'))
  assert.equal(await copied(), directPrompt)
  await click('更多操作「直接复制提示词」', libRow('直接复制提示词'))
  assert.equal(
    await libRow('直接复制提示词').locator('.menu-options').getByRole('button', { name: '复制提示词' }).count(),
    0,
  )
  await p.keyboard.press('Escape')
  await click('复制规则「首页规则」', libRow('首页规则'))
  await click('复制规则', dialog)
  await dialog.getByText('已复制', { exact: true }).waitFor()
  assert.equal(await copied(), ruleText)
  await click('完成', dialog)
  await click('更多操作「首页规则」', libRow('首页规则'))
  assert.equal(
    await libRow('首页规则').locator('.menu-options').getByRole('button', { name: '复制规则' }).count(),
    0,
  )
  await p.keyboard.press('Escape')
  await click('复制上下文「首页上下文」', libRow('首页上下文'))
  await click('复制上下文', dialog)
  await dialog.getByText('已复制', { exact: true }).waitFor()
  assert.equal(await copied(), contextText)
  await click('完成', dialog)
  await click('开始执行「每周工作复盘」', libRow('每周工作复盘'))
  await heading('每周工作复盘', reader)
  await p.locator('.steps input').first().check()
  await click('返回列表', reader)
  await libRow('每周工作复盘')
    .getByRole('button', { name: '继续执行「每周工作复盘」', exact: true })
    .waitFor()
  // 共享 ActionMenu 回归：工具栏「导入」菜单仍支持方向键和 Escape
  await click('导入', p.locator('.asset-tools'))
  await p.locator('.asset-tools .menu-options').waitFor()
  await p.keyboard.press('ArrowDown')
  await p.keyboard.press('Escape')
  assert.equal(await p.locator('.asset-tools .menu-options').count(), 0)
  // 桌面资产库卡片视图分类型主动作与二级菜单
  await click('卡片视图')
  assert.equal(
    await libCard('首页技能').getByRole('button', { name: /收藏「首页技能」/ }).count(),
    0,
  )
  await click('更多操作「首页技能」', libCard('首页技能'))
  await click('取消收藏', libCard('首页技能').locator('.menu-options'))
  await p.getByText('已取消收藏', { exact: true }).waitFor()
  await click('更多操作「首页技能」', libCard('首页技能'))
  await libCard('首页技能')
    .locator('.menu-options')
    .getByRole('button', { name: '收藏', exact: true })
    .waitFor()
  await p.keyboard.press('Escape')
  await click('打开使用说明', libCard('首页技能'))
  await heading('首页技能', reader)
  await click('返回列表', reader)
  await click('填入变量', libCard('技术方案评审'))
  await field('关注点').fill('卡片验证')
  await click('复制提示词', dialog)
  await dialog.getByText('已复制填入后的文本', { exact: true }).waitFor()
  assert.match(await copied(), /卡片验证/)
  await click('关闭预览', dialog)
  await click('复制提示词', libCard('直接复制提示词'))
  assert.equal(await copied(), directPrompt)
  await click('复制规则', libCard('首页规则'))
  await click('复制规则', dialog)
  await dialog.getByText('已复制', { exact: true }).waitFor()
  assert.equal(await copied(), ruleText)
  await click('完成', dialog)
  await click('复制上下文', libCard('首页上下文'))
  await click('复制上下文', dialog)
  await dialog.getByText('已复制', { exact: true }).waitFor()
  assert.equal(await copied(), contextText)
  await click('完成', dialog)
  await click('继续执行', libCard('每周工作复盘'))
  await p.locator('.steps').waitFor()
  await click('重置进度')
  await click('返回列表', reader)
  await click('列表视图')
  // 桌面资产库高级筛选：默认收起、展开、数量、左侧类型联动、chips、搜索与阅读返回、批量选择保活
  const moreFilters = p.locator('.more-filters')
  await field('场景筛选').waitFor()
  await moreFilters.waitFor()
  assert.equal(await moreFilters.getAttribute('aria-expanded'), 'false')
  assert.equal(await field('工具筛选').isVisible(), false)
  assert.equal(await field('类型筛选').isVisible(), false)
  await snap('desktop-library-collapsed')
  await moreFilters.click()
  assert.equal(await moreFilters.getAttribute('aria-expanded'), 'true')
  assert.equal(await field('工具筛选').isVisible(), true)
  await snap('desktop-library-expanded')
  await field('工具筛选').selectOption('Codex')
  assert.equal(await moreFilters.locator('.count').innerText(), '1')
  assert.deepEqual(
    (await p.locator('.result-set .row-text b').allTextContents()).sort(),
    ['技术方案评审', '每周工作复盘'].sort(),
  )
  await moreFilters.click()
  assert.equal(await moreFilters.getAttribute('aria-expanded'), 'false')
  assert.equal(await field('工具筛选').isVisible(), false)
  assert.equal(await moreFilters.locator('.count').innerText(), '1')
  await p.locator('.criteria').getByRole('button', { name: '工具 · Codex', exact: true }).waitFor()
  await p.locator('.asset-index').getByRole('button', { name: /^提示词/ }).click()
  assert.equal(await moreFilters.locator('.count').innerText(), '2')
  await p.locator('.criteria').getByRole('button', { name: '类型 · 提示词', exact: true }).waitFor()
  assert.deepEqual(await p.locator('.result-set .row-text b').allTextContents(), ['技术方案评审'])
  await field('当前列表内搜索').fill('评审')
  assert.deepEqual(await p.locator('.result-set .row-text b').allTextContents(), ['技术方案评审'])
  await p.locator('.result-set .entry').filter({ hasText: '技术方案评审' }).first().click()
  await heading('技术方案评审', reader)
  await click('返回列表', reader)
  assert.equal(await field('当前列表内搜索').inputValue(), '评审')
  assert.equal(await moreFilters.locator('.count').innerText(), '2')
  await p.locator('.criteria').getByRole('button', { name: '工具 · Codex', exact: true }).waitFor()
  await p.locator('.criteria').getByRole('button', { name: '类型 · 提示词', exact: true }).waitFor()
  await click('批量选择', p.locator('.asset-tools'))
  await p.getByRole('checkbox', { name: '选择「技术方案评审」', exact: true }).check()
  await click('退出选择', p.locator('.asset-tools'))
  assert.equal(await field('当前列表内搜索').inputValue(), '评审')
  assert.equal(await moreFilters.locator('.count').innerText(), '2')
  await click('工具 · Codex', p.locator('.criteria'))
  assert.equal(await moreFilters.locator('.count').innerText(), '1')
  await click('清除筛选', p.locator('.filters'))
  assert.equal(await field('当前列表内搜索').inputValue(), '')
  assert.equal(await moreFilters.locator('.count').count(), 0)
  assert.equal(await p.locator('.criteria').count(), 0)
  // 非资产库页面保持默认展示模式
  await click('浏览历史', p.locator('.site-foot'))
  await heading('最近浏览')
  await libRow('首页技能')
    .getByRole('button', { name: '复制入口源码「首页技能」', exact: true })
    .waitFor()
  await click('资产库', p.locator('nav'))
  await p.locator('.result-set .entry').filter({ hasText: '技术方案评审' }).first().click()
  await heading('技术方案评审', reader)
  await click('返回列表', reader)
  await click('工作台', p.locator('nav'))
  await common('技术方案评审')
    .getByRole('button', { name: '收藏「技术方案评审」', exact: true })
    .waitFor()
  assert.equal(
    await common('技术方案评审')
      .getByRole('button', { name: '更多操作「技术方案评审」', exact: true })
      .count(),
    0,
  )
  await click('填入变量', common('技术方案评审'))
  await field('关注点').fill('首页验证')
  await click('复制提示词', dialog)
  await dialog.getByText('已复制填入后的文本', { exact: true }).waitFor()
  assert.match(await copied(), /首页验证/)
  await click('关闭预览', dialog)
  assert.equal(
    await history('技术方案评审').getByRole('button', { name: '复制提示词「技术方案评审」' }).count(),
    0,
  )
  await click('资产库', p.locator('nav'))
  await p.locator('.result-set .entry').filter({ hasText: '每周工作复盘' }).first().click()
  await heading('每周工作复盘', reader)
  await click('返回列表', reader)
  await click('工作台', p.locator('nav'))
  await click('开始执行', common('每周工作复盘'))
  await p.locator('.steps input').first().check()
  await click('返回列表', reader)
  await click('继续执行', common('每周工作复盘'))
  await p.locator('.steps').waitFor()
  await click('返回列表', reader)
  await click('整理「首页待整理」')
  await heading('整理成资产', dialog)
  await click('关闭', dialog)
  await click('管理场景', p.locator('.hero'))
  await dialog.locator('[data-task-scene="软件研发"]').click()
  await dialog.locator('.task-open').filter({ hasText: '首页组合甲' }).click()
  await heading('首页组合甲', dialog)
  await click('返回', dialog)
  await click('返回', dialog)
  await click('完成', dialog)
  await click('打开组合「首页组合甲」', p.locator('.continue-work'))
  await heading('首页组合甲', dialog)
  await click('返回', dialog)
  await p.context().close()
  console.log('✓ 首页与资产库列表/卡片分类型主动作均可完成，其他列表保持默认模式')
}

async function limitedStorage() {
  const p = await setup()
  const { click, heading, reader, dialog } = controls(p)
  await p.addInitScript(() =>
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw Error('disabled')
      },
    }),
  )
  await p.reload()
  await click('开始执行')
  await heading('每周工作复盘', reader)
  await p.locator('.steps input').first().check()
  await p.getByText('浏览器无法保存进度，当前页仍可继续勾选。', { exact: true }).waitFor()
  assert.equal(await p.locator('.steps input:checked').count(), 1)
  await click('工作台')
  await click('资产库', p.locator('nav'))
  await click('卡片视图')
  await p.getByText('浏览器暂时无法保存视图偏好', { exact: true }).waitFor()
  await p.locator('.listing .asset-card').first().waitFor()
  await click('工作台')
  await click('管理场景', p.locator('.hero'))
  await dialog.locator('[data-task-scene="软件研发"]').click()
  await dialog.locator('.task-open').filter({ hasText: '首页组合甲' }).click()
  await heading('首页组合甲', dialog)
  await p.context().close()
  console.log('✓ 浏览器禁用本地存储时仍可操作，临时进度、组合使用与偏好提示正常')
}
