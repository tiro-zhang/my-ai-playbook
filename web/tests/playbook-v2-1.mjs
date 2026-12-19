// Real Chrome, local HTTP, temporary libraries and an isolated clipboard.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { chromium } from 'playwright'
import { fixture } from './transfer-fixture.mjs'
import {
  searchAndRead,
  scopes,
  delayedSearch,
  staleRead,
  sourcePositions,
  returnAfterRefresh,
  ownedActions,
} from './v21/search.mjs'

import {
  completeJourney,
  filtersAndHidden,
  narrowSelection,
  partialAndMixed,
  staleSelection,
  sceneAssociation,
  remainingScene,
  protectInput,
  retryAndRecovery,
} from './v21/organize.mjs'
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const shots = fs.mkdtempSync(join(tmpdir(), 'playbook-v21-ui-'))
console.log('screenshots', shots)
async function scenario(task, mobile = false) {
  if (process.argv.length > 2 && !process.argv.slice(2).includes(task.name)) return
  const f = fixture()
  const url = await f.listen()
  const ctx = await browser.newContext({
    viewport: { width: mobile ? 375 : 1440, height: mobile ? 812 : 960 },
    hasTouch: mobile,
    isMobile: mobile,
    reducedMotion: 'reduce',
  })
  const errors = [],
    calls = []
  await ctx.route('**/*', (route) => {
    const request = route.request()
    if (!request.url().startsWith(url + '/')) {
      errors.push('unexpected request: ' + request.url())
      return route.abort()
    }
    calls.push(request.url().slice(url.length))
    return route.continue()
  })
  await ctx.addInitScript(() => {
    window.writes = []
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (text) => window.writes.push(text) },
    })
  })
  ctx.on('page', (page) => page.on('pageerror', (e) => errors.push(e.message)))
  const p = await ctx.newPage()
  p.setDefaultTimeout(6500)
  const button = (name, where = p) =>
    where.getByRole('button', { name, exact: typeof name === 'string' })
  const field = (name, where = p) => where.getByLabel(name, { exact: true })
  const tap = (el) => (mobile ? el.tap() : el.click())
  const click = (name, where) => tap(button(name, where))
  const dialog = p.locator('dialog[open]').last(),
    paper = p.locator('.paper')
  const open = async (hash = 'home') => {
    await p.goto(url + '/#' + hash)
    await p.locator('.lamp.connected').waitFor()
  }
  const shot = async (name) => {
    await p.screenshot({
      path: join(shots, (mobile ? 'touch-' : 'desktop-') + name + '.png'),
      animations: 'disabled',
    })
    const over = await p.evaluate(() =>
      Array.from(
        document.querySelectorAll(
          'html,.result-set,.asset-row,.asset-card,.doc-hits,.paper,.listing,.package-bar,.batch-strip,.manage-panel,.manage-footer,.manage-body,dialog[open]',
        ),
      )
        .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 1)
        .map((el) => [el.className, el.clientWidth, el.scrollWidth]),
    )
    assert.deepEqual(over, [], name)
  }
  // Use actual sequential keyboard access. A scripted focus() can conceal an unreachable action.
  const reach = async (locator, reverse = false) => {
    await locator.waitFor()
    for (let i = 0; i < 130; i++) {
      if (await locator.evaluate((el) => el === document.activeElement)) return
      await p.keyboard.press(reverse ? 'Shift+Tab' : 'Tab')
    }
    assert.fail('unable to reach ' + locator + ' by keyboard')
  }
  const activate = async (locator, reverse = false) => {
    if (mobile) return locator.tap()
    await reach(locator, reverse)
    await p.keyboard.press(
      (await locator.evaluate((el) => el.type === 'checkbox')) ? 'Space' : 'Enter',
    )
  }
  const refresh = async () => {
    const done = p.waitForResponse((r) => r.url() === url + '/api/library')
    await p.evaluate(() => window.dispatchEvent(new Event('focus')))
    await done
    await p.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    )
  }
  try {
    await task({
      ...f,
      p,
      url,
      ctx,
      mobile,
      calls,
      button,
      field,
      dialog,
      paper,
      tap,
      click,
      open,
      shot,
      activate,
      reach,
      refresh,
    })
    assert.deepEqual(errors, [])
    assert.ok(!fs.existsSync(join(f.base, 'executed')))
    console.log('✓', task.name, mobile ? '375 touch' : '1440 desktop')
  } catch (error) {
    console.error(task.name, errors, (await p.locator('body').innerText()).slice(0, 1000))
    await p.screenshot({ path: join(shots, 'failure.png') }).catch(() => {})
    throw error
  } finally {
    await ctx.close()
    f.cleanup()
  }
}
try {
  await scenario(completeJourney)
  await scenario(completeJourney, true)
  await scenario(filtersAndHidden)
  await scenario(narrowSelection, true)
  await scenario(partialAndMixed)
  await scenario(staleSelection)
  await scenario(sceneAssociation)
  await scenario(sceneAssociation, true)
  await scenario(remainingScene)
  await scenario(protectInput)
  await scenario(protectInput, true)
  await scenario(retryAndRecovery)
  await scenario(searchAndRead)
  await scenario(searchAndRead, true)
  await scenario(scopes)
  await scenario(delayedSearch)
  await scenario(staleRead)
  await scenario(sourcePositions, true)
  await scenario(ownedActions)
  await scenario(returnAfterRefresh)
  await scenario(returnAfterRefresh, true)
} finally {
  await browser.close()
}
