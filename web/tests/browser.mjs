// A disposable copy for browser acceptance. No writes to the repository.
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { app } from '../server/main.mjs'
const root = fs.mkdtempSync(join(tmpdir(), 'playbook-preview-'))
fs.cpSync(new URL('../../templates', import.meta.url), join(root, 'templates'), { recursive: true })
for (const dir of ['prompts/学习研究', 'sop/软件研发', 'tools/Codex'])
  fs.mkdirSync(join(root, dir), { recursive: true })
const home = fs.mkdtempSync(join(root, '.test-home-'))
const server = app(root, { home })
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const shots = fs.mkdtempSync(join(tmpdir(), 'playbook-shots-'))
console.log(shots)
let browser
try {
  await new Promise((resolve, reject) => server.on('error', reject).listen(0, '127.0.0.1', resolve))
  browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--disable-gpu', '--window-size=1700,1400'],
  })
  const page = await browser.newPage({
    viewport: { width: 1440, height: 960 },
    reducedMotion: 'reduce',
  })
  await page.addInitScript(() => {
    let value = ''
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text) => {
          value = text
        },
        readText: async () => value,
      },
    })
  })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.setDefaultTimeout(4500)
  const click = (name, scope = page) => scope.getByRole('button', { name, exact: true }).click()
  const dialog = page.getByRole('dialog')
  const read = page.locator('.reading')
  const snap = async (name) => {
    await page.screenshot({
      path: join(shots, name + '.png'),
      fullPage: page.viewportSize().width > 720,
    })
    assert(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'horizontal overflow: ' + name,
    )
  }
  await page.goto('http://127.0.0.1:' + server.address().port)
  await page.getByText('从一次有用的实践开始').waitFor()
  assert.deepEqual(await page.locator('.start-here .tile b').allTextContents(), [
    '提示词',
    'Skills',
    'Agent 规则',
    '上下文',
    'SOP',
    '工具经验',
    '案例复盘',
    '通用原则',
  ])
  await snap('home')
  await page.setViewportSize({ width: 390, height: 844 })
  await snap('mobile')
  await click('快速记录')
  await dialog.getByLabel('标题').fill('测试会议')
  await dialog.getByLabel('正文').fill('先核对负责人')
  await click('保存到收件箱', dialog)
  await read.getByText('先核对负责人').waitFor()
  await snap('reader')
  await click('交给 Codex 整理', read)
  const request = await dialog.getByLabel('整理请求').inputValue()
  assert.match(request, /inbox\/测试会议.md/)
  assert.doesNotMatch(request, /先核对负责人|\.playbook|\/Users\//)
  await click('复制请求', dialog)
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), request)
  await click('取消', dialog)
  await click('整理为…', read)
  await click('提示词', read)
  await page.setViewportSize({ width: 1280, height: 860 })
  await dialog.getByLabel('验证状态').selectOption('需复查')
  const input = dialog.getByLabel('正文')
  await input.fill((await input.inputValue()).replace('〈任务〉', '{{name}} 和 {{title}}'))
  await snap('editor')
  await click('预览', dialog)
  await dialog.getByRole('heading', { name: '测试会议' }).waitFor()
  await click('保存', dialog)
  await read.getByRole('button', { name: '复制提示词' }).waitFor()
  assert.match(
    fs.readFileSync(join(root, 'prompts/学习研究/测试会议.md'), 'utf8'),
    /完成\{\{name\}\} 和 \{\{title\}\}/,
  )
  await click('加入收藏', read)
  await click('复制提示词', read)
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /^请根据/)
  await click('收件箱原文', read)
  await read.getByText('先核对负责人').waitFor()
  await click('返回列表', read)
  await page.reload()
  await page.getByText('常用资产').waitFor()
  await snap('populated')
  await click('资产统计')
  await page.getByText('资产分布').waitFor()
  const ring = await page.locator('.donut').boundingBox()
  const label = await page.locator('.donut b').boundingBox()
  assert(Math.abs(ring.x + ring.width / 2 - label.x - label.width / 2) < 1)
  await page.getByRole('button', { name: /需复查 1/ }).click()
  assert.equal(await page.locator('article').count(), 1)
  await page.getByLabel('场景筛选').selectOption('学习研究')
  assert.equal(await page.locator('article').count(), 1)
  await click('我的收藏')
  await click('卡片视图')
  await page.getByText('需复查', { exact: true }).filter({ visible: true }).first().waitFor()
  await page.keyboard.press('Control+k')
  await page.getByLabel('搜索全部内容').fill('核对负责人')
  await page.locator('article .entry').click()
  await click('编辑', read)
  await dialog.getByLabel('正文').fill('# 测试会议\n\n修改后')
  await click('保存', dialog)
  await read.getByText('修改后').waitFor()
  assert.match(fs.readFileSync(join(root, 'inbox/测试会议.md'), 'utf8'), /修改后/)
  await click('返回列表', read)
  await page.getByRole('button', { name: '模板中心', exact: true }).first().click()
  for (const k of ['Skills', 'SOP', '工具经验', '案例复盘', '通用原则']) {
    await page.locator('.tile').filter({ hasText: k }).click()
    await dialog.getByLabel('标题').fill(k + ' 测试')
    if (k === 'Skills') await dialog.getByLabel('Skill 标识').fill('test-skill')
    await click('保存', dialog)
    await read.getByRole('heading', { name: k + ' 测试' }).waitFor()
    await click('返回列表', read)
    await page.getByRole('button', { name: '模板中心', exact: true }).first().click()
  }
  await click('工作台')
  await click('资产统计')
  await page.getByLabel('积累趋势范围').selectOption('30')
  await snap('library')
  await click('关闭', dialog)
  // Exercise a fresh draft, restart the page, then find the resulting asset by both facets.
  await click('新建资产')
  await dialog.locator('.tile').filter({ hasText: 'SOP' }).click()
  await dialog.getByLabel('标题').fill('交接复核')
  await dialog.getByLabel('操作步骤').fill('确定范围\n交接并复核')
  await dialog.getByLabel('场景', { exact: true }).fill('软件研发，日常办公')
  await dialog.getByLabel('工具', { exact: true }).fill('Codex, codex')
  await dialog.getByLabel('标签', { exact: true }).fill('验收')
  await dialog.getByText('草稿已暂存', { exact: true }).waitFor()
  const target = join(root, 'sop/软件研发/交接复核.md')
  assert.equal(fs.existsSync(target), false)
  await page.reload()
  await page.locator('.draftList button').filter({ hasText: '交接复核' }).click()
  assert.equal(await dialog.getByLabel('工具', { exact: true }).inputValue(), 'Codex')
  await click('保存', dialog)
  await read.getByRole('heading', { name: '交接复核' }).waitFor()
  await click('返回列表', read)
  await page.getByLabel('搜索全部内容').fill('交接 codex')
  await page.getByLabel('场景筛选').selectOption('日常办公')
  await page.getByLabel('工具筛选').selectOption('Codex')
  assert.equal(await page.locator('.result-set .entry').count(), 1)
  await page.locator('.result-set .entry').click()
  await read.getByRole('heading', { name: '交接复核' }).waitFor()
  await snap('split')
  await click('编辑', read)
  await input.fill('# 草稿版本')
  fs.writeFileSync(target, '# 外部版本')
  await click('保存', dialog)
  await dialog.getByText('# 外部版本', { exact: true }).waitFor()
  assert.equal(await input.inputValue(), '# 草稿版本')
  assert.equal(fs.readFileSync(target, 'utf8'), '# 外部版本')
  await click('以磁盘版为基准手动合并', dialog)
  await input.fill('# 合并版本')
  await input.press('Control+Enter')
  await read.getByRole('heading', { name: '合并版本' }).waitFor()
  assert.equal(fs.readFileSync(target, 'utf8'), '# 合并版本')
  await click('工作台')
  await page.setViewportSize({ width: 375, height: 812 })
  await page.reload()
  await page.getByText('常用资产').waitFor()
  await snap('compact')
  assert.deepEqual(errors, [])
  console.log('Browser acceptance passed')
} finally {
  await browser?.close()
  server.close()
  fs.rmSync(root, { recursive: true, force: true })
}
