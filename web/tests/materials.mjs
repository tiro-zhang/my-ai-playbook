// End-to-end regression on temporary notes. No real home, clipboard or network.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { chromium } from 'playwright'
import { fixture, write, fileList, apply } from './transfer-fixture.mjs'
import { assetTrash } from '../server/trash.mjs'

const { root, home, db, listen, cleanup } = fixture()
const shots = fs.mkdtempSync(join(tmpdir(), 'playbook-materials-'))
const errors = []
const source = join(root, 'AGENTS.md')
const secret = 'PRIVATE_EXAMPLE'
const rule = '评审前先列出调用方。\n  保留缩进和 {{变量}}\n```md\n# 核对\n```\n'
const background = '订单变更后通知下游。\r\n\r\n- 创建\r\n- 取消\r\n'
const prompt = '请检查 {{变更说明}} 的兼容性。'
const rulePath = 'rules/项目/接口评审约定.md'
const contextPath = 'contexts/业务/订单服务概览.md'
const promptPath = 'prompts/软件研发/评审变更.md'
write(source, secret + '\n' + rule)
write(join(home, '.codex/AGENTS.md'), '用户示例')
write(
  join(root, promptPath),
  '# 评审变更\n\n```js\n忽略\n```\n\n## 可直接复制的提示词\n\n```text\n' + prompt + '\n```',
)
write(join(root, 'inbox/test.md'), '# 未整理的记录')
const url = await listen()
let browser
console.log('screenshots', shots)
try {
  browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    env: { ...process.env, HOME: home },
    args: ['--disable-gpu', '--disable-background-networking'],
  })
  const context = await browser.newContext({
    viewport: { width: 1440, height: 940 },
    hasTouch: true,
    reducedMotion: 'reduce',
  })
  await context.addInitScript(() => {
    window.writes = []
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (value) => {
          if (window.denied) throw Error('模拟拒绝')
          window.writes.push(value)
        },
      },
    })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(5000)
  const requests = []
  await page.route('**/*', (route) => {
    const req = route.request(),
      target = new URL(req.url())
    if (target.origin !== url) {
      errors.push('外部请求')
      return route.abort()
    }
    if (req.method() === 'POST') requests.push([target.pathname, req.postData()])
    return route.continue()
  })
  page.on('pageerror', (e) => errors.push(e.message))
  const dialog = page.getByRole('dialog')
  const button = (name, scope = dialog) =>
    scope.getByRole('button', { name, exact: typeof name === 'string' })
  const click = (name, scope = dialog) => button(name, scope).click()
  const field = (name) => dialog.getByLabel(name, { exact: true })
  const copied = () => page.evaluate(() => window.writes)
  const preview = dialog.locator('[aria-label="复制预览"]')
  const choose = (path) =>
    dialog.locator('.compose-matches label').filter({ hasText: path }).getByRole('checkbox')
  const shot = async (name) => {
    const overflow = await page.evaluate(() =>
      ['html', 'dialog', '.manage-body', '.material-fields', '.material-text'].filter((s) => {
        const node = document.querySelector(s)
        return node && node.scrollWidth > node.clientWidth + 1
      }),
    )
    assert.deepEqual(overflow, [], name)
    await page.screenshot({ path: join(shots, name + '.png') })
  }
  await page.goto(url + '/#all')
  await button('组合使用', page).waitFor()
  await click('导入', page)
  await click('扫描本机规则', page)
  assert.equal(requests.length, 0)
  await click('开始扫描')
  const project = field('收录 当前项目 AGENTS.md')
  await project.waitFor()
  assert.equal(await project.isChecked(), false)
  assert.deepEqual(JSON.parse(requests[0][1]), { sources: ['project-agents', 'project-claude'] })
  await project.check()
  await click(/^核对所选（1/)
  await field('名称').fill('接口评审约定')
  await field('拟保存正文').fill(rule)
  await click(/^预览入库/)
  await dialog.getByText(rulePath, { exact: true }).waitFor()
  assert.ok(!(await dialog.innerText()).includes(secret))
  assert.deepEqual(db.drafts.list(), [])
  assert.ok(!fs.existsSync(join(root, 'rules')))
  await shot('redacted')
  await click(/^确认导入/)
  await button('完成').waitFor()
  await click('完成')
  assert.equal(db.list().notes.find((n) => n.path === rulePath).reuse.snippet, rule)
  assert.equal(fs.readFileSync(source, 'utf8'), secret + '\n' + rule)
  await click('导入', page)
  await click('导入 Markdown', page)
  await dialog.locator('input[type=file]').setInputFiles({
    name: '订单服务概览.MD',
    mimeType: 'text/markdown',
    buffer: Buffer.from(background),
  })
  await field('分类').selectOption('业务')
  await click(/^预览入库/)
  const finalCopy = await dialog.locator('pre').textContent()
  await click(/^确认导入/)
  await button('完成').waitFor()
  await click('完成')
  assert.equal(fs.readFileSync(join(root, contextPath), 'utf8'), finalCopy)
  assert.equal(db.list().notes.find((n) => n.path === contextPath).reuse.snippet, background)
  assert.ok(requests.every((x) => !x[1].includes(secret)))
  assert.ok(
    !(
      await page.evaluate(() => JSON.stringify([localStorage, sessionStorage, history.state]))
    ).includes(secret),
  )
  console.log('✓ 主动扫描、逐项脱敏、手选大写扩展名、CRLF 副本和隐私边界')
  await page.locator('.entry[data-path="' + contextPath + '"]').waitFor()
  await shot('library')
  const assets = fileList(root)
  await click('组合使用', page)
  assert.equal(await dialog.getByRole('checkbox').count(), 3)
  assert.ok(await button('预览组合').isDisabled())
  await choose(promptPath).check()
  await field('材料类型').selectOption('rules')
  await choose(rulePath).check()
  await field('材料类型').selectOption('contexts')
  await field('材料分类').selectOption('业务')
  await choose(contextPath).check()
  await field('材料类型').selectOption('')
  await button('下移').first().press('Enter')
  await button('下移').nth(1).press('Enter')
  const selected = () => dialog.locator('.chosen-items li .compose-label small').allTextContents()
  assert.deepEqual(await selected(), [rulePath, contextPath, promptPath])
  await shot('selection')
  await click('预览组合')
  const expected =
    '[Agent 规则] 接口评审约定\n' +
    rule +
    '\n\n[上下文] 订单服务概览\n' +
    background +
    '\n\n[提示词] 评审变更\n' +
    prompt
  assert.equal(await preview.textContent(), expected)
  await shot('preview')
  assert.deepEqual(await copied(), [])
  await click('复制组合内容')
  await dialog.getByText('已复制', { exact: true }).waitFor()
  assert.deepEqual(await copied(), [expected])
  assert.deepEqual(fileList(root), assets)
  await click('返回调整')
  assert.deepEqual(await selected(), [rulePath, contextPath, promptPath])
  await click('预览组合')
  await preview.waitFor()
  const trash = assetTrash(root, db)
  apply(trash, { action: 'trash', paths: [rulePath] })
  apply(trash, { action: 'restore', id: trash.trash({}).items[0].id })
  await click('复制组合内容')
  await click('核对新版本')
  await click('使用新版本')
  assert.deepEqual(await copied(), [expected])
  await click('预览组合')
  assert.equal(await preview.textContent(), expected)
  await page.route('**/api/library', (route) => route.abort(), { times: 1 })
  await click('复制组合内容')
  await dialog.getByText(/无法核对最新版本/).waitFor()
  assert.deepEqual(await copied(), [expected])
  await page.evaluate(() => (window.denied = true))
  await click('复制组合内容')
  assert.equal(await field('手动复制').inputValue(), expected.replaceAll('\r\n', '\n'))
  assert.deepEqual(await copied(), [expected])
  await click('取消')
  assert.ok(await button('组合使用', page).evaluate((n) => n === document.activeElement))
  console.log('✓ 跨筛选排序、精确复制、原样恢复后重新确认、断网与剪贴板拒绝')
  await page.evaluate(() => (window.denied = false))
  await page.setViewportSize({ width: 375, height: 812 })
  await shot('mobile-library')
  await button('组合使用', page).tap()
  assert.deepEqual(await selected(), [])
  await choose(contextPath).tap()
  await choose(rulePath).tap()
  await button('上移').last().tap()
  await shot('mobile-selection')
  await button('预览组合').tap()
  await preview.waitFor()
  await shot('mobile-preview')
  await button('复制组合内容').tap()
  await dialog.getByText('已复制', { exact: true }).waitFor()
  assert.equal((await copied()).at(-1), expected.split('\n\n[提示词]')[0])
  await click('完成')
  await button('复制上下文「订单服务概览」', page).tap()
  assert.equal(await preview.textContent(), background)
  await button('复制上下文').tap()
  await dialog.getByText('已复制', { exact: true }).waitFor()
  assert.equal((await copied()).at(-1), background)
  await click('完成')
  assert.deepEqual(errors, [])
  console.log('✓ 375 像素触控选材与单独复制，关闭后清单不保留')
  await page.setViewportSize({ width: 1280, height: 860 })
  const inbox = 'inbox/test.md'
  const original = fs.readFileSync(join(root, inbox), 'utf8')
  for (const [area, label, body, notes] of [
    ['rules', 'Agent 规则', '规则正文', '例外与核对条件'],
    ['contexts', '上下文', '背景正文', '备注'],
  ]) {
    await page.goto(url + '/#read/' + encodeURIComponent(inbox))
    await page.reload()
    const reader = page.locator('.reading')
    await click('整理为…', reader)
    await click(label, reader)
    await click('带入' + body)
    assert.equal(await field(body).inputValue(), original)
    assert.equal(await field(notes).inputValue(), '')
    await field('标题').fill('有回链的材料')
    await field('分类').selectOption('项目')
    await field(notes).fill('备注不随正文复制')
    await click('保留草稿退出')
    await click('工作台', page.locator('nav'))
    await page.locator('.draftList button').filter({ hasText: '有回链的材料' }).click()
    assert.equal(await field(body).inputValue(), original)
    await click('保存')
    const path = area + '/项目/有回链的材料.md'
    await reader.getByText(path, { exact: true }).waitFor()
    const saved = db.list().notes.find((n) => n.path === path)
    assert.equal(saved.reuse.snippet, original)
    assert.deepEqual(saved.info.sources, [inbox])
  }
  assert.equal(fs.readFileSync(join(root, inbox), 'utf8'), original)
  for (const name of ['rule', 'context']) fs.unlinkSync(join(root, 'templates', name + '.md'))
  await page.goto(url + '/#templates')
  await page.reload()
  await page.locator('.tile').filter({ hasText: '上下文' }).click()
  await field('标题').fill('旧库新增')
  await field('背景正文').fill('旧模板也能新建')
  await click('保存')
  await page.getByText('contexts/项目/旧库新增.md', { exact: true }).waitFor()
  assert.ok(!fs.existsSync(join(root, 'templates/context.md')))
  assert.deepEqual(errors, [])
  console.log('✓ 原文带入可复用字段、两类草稿恢复与回链、只有旧模板也能新增')
} finally {
  await browser?.close()
  cleanup()
}
