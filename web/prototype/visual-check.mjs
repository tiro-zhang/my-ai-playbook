import { chromium } from 'playwright'
import sharp from 'sharp'
import { preview } from './preview.mjs'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const app = preview()
await new Promise((r) => app.listen(0, '127.0.0.1', r))
const base = 'http://127.0.0.1:' + app.address().port
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--disable-gpu', '--window-size=1700,1400'],
})
const errors = []
try {
  const page = await browser.newPage({ reducedMotion: 'reduce' })
  page.setDefaultTimeout(3500)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (e) => {
    if (e.type() === 'error') errors.push(e.text())
  })
  async function snap(name, w = 1440, h = 960) {
    // Resize from a larger viewport so the compositor paints the full bottom edge.
    await page.setViewportSize({ width: w, height: h + 140 })
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
    await page.setViewportSize({ width: w, height: h })
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
    const path = fileURLToPath(new URL('../dist/prototype/' + name + '.png', import.meta.url))
    const shot = await page.screenshot({ path, animations: 'disabled' })
    const pixels = await sharp(shot).removeAlpha().raw().toBuffer()
    assert(
      !pixels.subarray(0, w * 3 * 56).equals(pixels.subarray(w * 3 * (h - 87), w * 3 * (h - 31))),
      name + ' has a repeated header in screenshot',
    )
    const info = await page.evaluate(() => [
      innerWidth,
      document.documentElement.scrollWidth,
      ...Array.from(document.querySelectorAll('dialog[open]')).map((d) => d.scrollWidth - d.clientWidth),
    ])
    console.log(name, info)
    assert.equal(info[0], info[1], name + ' has horizontal overflow')
    assert(
      info.slice(2).every((n) => n === 0),
      name + ' has horizontal overflow in modal',
    )
  }
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  await page.goto(base)
  await page.getByRole('heading', { name: '常用资产' }).waitFor()
  await snap('home')
  await snap('laptop', 1280, 800)
  await snap('tablet', 820, 1180)
  await snap('mobile', 390, 844)
  await snap('narrow', 320, 660)
  await page.setViewportSize({ width: 1360, height: 900 })
  await click('填入变量')
  await page.getByLabel('评审重点').fill('异常恢复和回退条件')
  await page
    .getByLabel('方案内容')
    .fill('第一阶段将搜索服务切换到新索引。新索引每小时同步一次，若出现查询超时，切回原索引。')
  await snap('prompt', 1360, 900)
  await snap('mobile-prompt', 390, 844)
  await click('关闭预览')
  await page.setViewportSize({ width: 1360, height: 900 })
  await click('继续执行')
  await snap('detail', 1360, 900)
  await snap('mobile-detail', 390, 844)
  await click('工作台')
  await page.getByLabel('搜索', { exact: true }).fill('评审 Codex')
  await page.locator('.row-text b').filter({ hasText: '技术方案评审' }).waitFor()
  await snap('search', 1360, 900)
  await snap('mobile-search', 390, 844)
  await click('清空搜索词')
  await page.setViewportSize({ width: 1360, height: 900 })
  await click('整理「从用户操作反推测试用例」')
  await page
    .getByLabel('操作步骤')
    .fill('写下用户想完成的目标\n按实际点击顺序列出操作\n逐步标出容易失败的条件\n与原有用例交叉检查')
  await snap('editor', 1360, 900)
  assert(
    await page.evaluate(
      () =>
        document.querySelector('.compose-grid .fields').getBoundingClientRect().bottom <
        document.querySelector('.compose .dialog-foot').getBoundingClientRect().top,
    ),
    'editor overlaps footer',
  )
  await snap('mobile-editor', 390, 844)
  await page.goto(base + '/#blank/home')
  await page.getByRole('heading', { name: '从一次有用的实践开始' }).waitFor()
  await snap('blank', 1360, 900)
  await snap('mobile-blank', 390, 844)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  app.close()
}
