// Real Chrome and HTTP with disposable book, tool directories and clipboard.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { chromium } from 'playwright'
import { fixture } from './transfer-fixture.mjs'
import {
  menus,
  directAndLateRead,
  legacyEntry,
  preserveReadingOffset,
  searchKeyboardFocus,
  restoredFileFocus,
} from './v2/navigation.mjs'
import { journey, historyAndFiles, toolCopies } from './v2/skills.mjs'
import {
  scenesAndSorting,
  batchSelection,
  concurrentClassification,
  classifyImports,
  namedCandidate,
} from './v2/organization.mjs'

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const shots = fs.mkdtempSync(join(tmpdir(), 'playbook-v2-'))
console.log('screenshots', shots)
async function scenario(task, mobile = false) {
  const f = fixture()
  const url = await f.listen()
  const ctx = await browser.newContext({
    viewport: { width: mobile ? 375 : 1440, height: mobile ? 812 : 960 },
    isMobile: mobile,
    hasTouch: mobile,
    reducedMotion: 'reduce',
  })
  const calls = [],
    errors = []
  await ctx.route('**/*', (route) => {
    const request = route.request()
    if (!request.url().startsWith(url + '/')) {
      errors.push('external ' + request.url())
      return route.abort()
    }
    calls.push(request.url().slice(url.length))
    return route.continue()
  })
  await ctx.addInitScript(() => {
    window.writes = []
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (value) => {
          if (window.rejectCopy) throw Error('refused')
          window.writes.push(value)
        },
      },
    })
  })
  ctx.on('page', (page) => page.on('pageerror', (e) => errors.push(e.message)))
  const p = await ctx.newPage()
  p.setDefaultTimeout(5000)
  const dialog = p.locator('dialog[open]').last(),
    reader = p.locator('.reading'),
    paper = p.locator('.paper')
  const button = (name, where = p) =>
    where.getByRole('button', { name, exact: typeof name === 'string' })
  const field = (name, where = p) => where.getByLabel(name, { exact: true })
  const hit = async (el) => {
    if (mobile) return el.tap()
    await el.and(p.locator(':enabled')).waitFor()
    await el.focus()
    assert.ok(
      await el.evaluate((node) => node === document.activeElement),
      'focus ' + (await el.innerText()),
    )
    await p.keyboard.press(
      (await el.evaluate((node) => node.type === 'checkbox')) ? 'Space' : 'Enter',
    )
  }
  const click = (name, where) => hit(button(name, where))
  const shot = async (name) => {
    await p.screenshot({
      path: join(shots, (mobile ? 'touch-' : 'desktop-') + name + '.png'),
      animations: 'disabled',
    })
    const overflow = await p.evaluate(() =>
      Array.from(
        document.querySelectorAll(
          'html, .paper, .listing, .readbar, .package-bar, .manage-panel, .manage-footer, .manage-body, dialog[open],.asset-index',
        ),
      )
        .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 1)
        .map((el) => [el.className, el.scrollWidth, el.clientWidth]),
    )
    assert.deepEqual(overflow, [], name)
  }
  const open = async (hash) => {
    await p.goto(url + '/#' + hash)
    await p.locator('.lamp.connected').waitFor()
  }
  const entry = (path) => p.locator('[data-path="' + path + '"]')
  const heading = (name, where = p) =>
    where.getByRole('heading', { name, exact: true }).first().waitFor()
  const refresh = async () => {
    const pending = p.waitForResponse((r) => r.url() === url + '/api/library')
    await p.evaluate(() => window.dispatchEvent(new Event('focus')))
    await pending
    await p.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
  }
  try {
    await task({
      ...f,
      ctx,
      p,
      url,
      errors,
      calls,
      dialog,
      reader,
      paper,
      button,
      field,
      hit,
      click,
      shot,
      open,
      entry,
      heading,
      refresh,
      mobile,
    })
    assert.deepEqual(errors, [])
    assert.ok(!fs.existsSync(join(f.base, 'executed')))
    console.log('✓', task.name, mobile ? '375 touch' : 'desktop')
  } catch (error) {
    console.error(task.name, errors, (await p.locator('body').innerText()).slice(0, 600))
    await p.screenshot({ path: join(shots, 'failure.png') }).catch(() => {})
    throw error
  } finally {
    await ctx.close()
    f.cleanup()
  }
}

try {
  await scenario(journey)
  await scenario(journey, true)
  await scenario(historyAndFiles)
  await scenario(menus)
  await scenario(menus, true)
  await scenario(scenesAndSorting)
  await scenario(namedCandidate)
  await scenario(toolCopies)
  await scenario(batchSelection)
  await scenario(concurrentClassification)
  await scenario(classifyImports)
  await scenario(directAndLateRead)
  await scenario(legacyEntry)
  await scenario(legacyEntry, true)
  await scenario(preserveReadingOffset)
  await scenario(preserveReadingOffset, true)
  await scenario(searchKeyboardFocus)
  await scenario(restoredFileFocus)
} finally {
  await browser.close()
}
