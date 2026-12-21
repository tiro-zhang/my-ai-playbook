import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { fileList, fixture } from './transfer-fixture.mjs'

const f = fixture()
const base = await f.listen()
const before = fileList(f.root)
const browser = await chromium.launch({ channel: 'chrome' })

async function check(mobile) {
  const width = mobile ? 375 : 1360
  const height = mobile ? 812 : 900
  const page = await browser.newPage({
    viewport: { width, height },
    hasTouch: mobile,
    isMobile: mobile,
    colorScheme: mobile ? 'dark' : 'light',
  })
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/*', (route) => {
    const request = route.request()
    if (request.method() === 'GET' && request.url().startsWith(base + '/')) return route.continue()
    errors.push(request.method() + ' ' + request.url())
    return route.abort()
  })
  const entry = page.getByRole('button', { name: /升级日志/ })
  const title = page.getByRole('heading', { name: '升级日志', exact: true })
  const timeline = page.locator('.release-entry')
  const pick = page.getByLabel('跳转到版本')
  const links = page.getByRole('complementary', { name: '快速定位' }).getByRole('button')
  const paint = () =>
    page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
  try {
    await page.goto(base)
    await page.locator('.home-layout').waitFor()
    const version = await entry.innerText()
    if (mobile) await entry.tap()
    else await entry.press('Enter')
    await title.waitFor()
    assert.equal(page.url(), base + '/#changelog')
    assert.equal(await page.title(), '升级日志 · AI Playbook')
    assert.equal((await timeline.locator('h2 span').first().innerText()).trim(), version)
    assert.equal(await timeline.getByText('最新', { exact: true }).count(), 1)
    const dates = await timeline.locator('time').allTextContents()
    assert.deepEqual(dates, [...dates].sort().reverse())
    assert.ok(dates.includes('2026-12-18'))
    for (const kind of ['新增', '优化', '修复'])
      assert.ok(await timeline.getByText(kind, { exact: true }).count())
    const headings = await timeline.locator('h2').allTextContents()
    for (const label of ['V2.4', 'V2.3', 'V2.2', 'V2.1', 'V2.0', '早期版本'])
      assert.ok(
        headings.some((h) => h.startsWith(label)),
        label,
      )
    for (const label of ['V2.2', '早期版本', '独立插件库']) {
      const i = headings.findIndex((h) => h.startsWith(label))
      assert.ok(i >= 0)
      if (mobile) await pick.selectOption(String(i))
      else await links.nth(i).press('Enter')
      await paint()
      assert.ok(
        await timeline
          .nth(i)
          .locator('h2')
          .evaluate((el) => {
            const rect = el.getBoundingClientRect()
            return el === document.activeElement && rect.top >= 0 && rect.bottom <= innerHeight
          }),
      )
      if (mobile) assert.equal(await pick.inputValue(), String(i))
      else assert.equal(await links.nth(i).getAttribute('aria-current'), 'location')
    }
    await page.getByRole('button', { name: '返回顶部' }).click()
    await paint()
    assert.equal(await page.evaluate(() => scrollY), 0)
    await page.goBack()
    await page.locator('.home-layout').waitFor()
    await page.goForward()
    await title.waitFor()
    await page.reload()
    await title.waitFor()
    await page.locator('.switcher').filter({ hasText: '本地库' }).waitFor()
    await page.keyboard.press('Control+k')
    await page.waitForURL('**/#search')
    await page.keyboard.press('Escape')
    await title.waitFor()
    for (const width of mobile
      ? [300, 320, 360, 375, 390, 415, 491, 680, 768]
      : [821, 920, 921, 1001, 1180, 1360]) {
      await page.setViewportSize({ width, height })
      const issues = await page.evaluate(() =>
        Array.from(document.querySelectorAll('html,.topline,.release-index,.release-layout'))
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((el) => el.className || 'html'),
      )
      assert.deepEqual(issues, [], 'overflow at ' + width + 'px ' + issues.join(','))
    }
    assert.equal(
      await page.locator('.changelog').evaluate((el) => getComputedStyle(el).colorScheme),
      mobile ? 'dark' : 'light',
    )
    assert.deepEqual(errors, [])
    console.log(
      '✓ 升级日志入口、版本定位、历史返回、搜索与窄屏布局',
      mobile ? '模拟触屏 · 深色' : '键盘 · 浅色',
    )
  } finally {
    await page.close()
  }
}
try {
  await check(false)
  await check(true)
  assert.deepEqual(fileList(f.root), before)
} finally {
  await browser.close()
  f.cleanup()
}
