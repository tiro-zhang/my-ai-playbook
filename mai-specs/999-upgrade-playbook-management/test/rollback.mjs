// From the repository root, after building both versions, run
// node mai-specs/999-upgrade-playbook-management/test/rollback.mjs /path/to/verified/v1
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import { fixture, client, digest, read, tinyPNG, meta, version } from './fixture.mjs'

assert(process.argv[2], 'Provide a V1.0 snapshot matching context/baseline.sha256')
const v1 = resolve(process.argv[2])
const baseline = read(new URL('../context/baseline.sha256', import.meta.url))
  .trim()
  .split('\n')
for (const row of baseline) {
  const [sha, path] = row.split('  ')
  assert.equal(digest(fs.readFileSync(join(v1, path))), sha, path)
}
console.log('TC-22 baseline verified:', baseline.length, 'files. Current web digest', version())
const oldApp = (await import(pathToFileURL(join(v1, 'web/server/main.mjs')))).app

await fixture(async ({ file, put, snapshot, start }) => {
  const inbox = 'inbox/虚构来源.md'
  const target = 'sop/软件研发/回退验收.md'
  const image = 'assets/tiny.png'
  const original =
    '# 回退验收\n\n原有操作\n\n[收件箱原文](../../inbox/虚构来源.md)\n\n![原图](../../assets/tiny.png)\n'
  put(inbox, '原文样本')
  put(target, original)
  put(image, tinyPNG)
  const before = [inbox, image, target].map(snapshot)
  const initial = client(await start(oldApp))
  const get = async (api) => (await api('library')).notes.find((n) => n.path === target)
  assert.equal((await get(initial)).content, original)
  await initial('favorite', { path: target, active: true })
  const api = client(await start())
  const loaded = await get(api)
  assert.deepEqual(loaded.info.scenes, ['软件研发'])
  assert.deepEqual([inbox, image, target].map(snapshot), before)
  const upgraded =
    meta({ scenes: ['软件研发', '个人生产力'], tools: ['Codex'], tags: ['补充'] }) +
    original +
    '\n新版补充\n'
  await api('save', { path: target, revision: loaded.revision, content: upgraded })
  const draft = await api('drafts', {
    fields: { category: 'inbox', name: '回退草稿', text: '另存样本' },
  })
  const backup = await api('drafts/' + draft.id)
  assert.equal(backup.fields.text, '另存样本')
  // Export to a separate private location in this fixture before downgrading.
  put('private/export.txt', backup.fields.text)
  const check = [target, '.playbook/favorites.json'].map(snapshot)
  const oldOrigin = await start(oldApp)
  const old = client(oldOrigin)
  const result = await get(old)
  assert.equal(result.content, upgraded)
  assert(!result.info)
  assert.deepEqual(await old('image?path=' + image), tinyPNG)
  await old('drafts', undefined, 404)
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    page.setDefaultTimeout(4500)
    await page.goto(oldOrigin)
    await page.getByText('回退验收', { exact: true }).first().click()
    const dialog = page.getByRole('dialog')
    await dialog.getByText('新版补充', { exact: true }).waitFor()
    await page.waitForFunction(() => document.querySelector('img[alt="原图"]')?.naturalWidth === 1)
    await dialog.getByRole('button', { name: '收件箱原文', exact: true }).click()
    await dialog.getByText('原文样本', { exact: true }).waitFor()
  } finally {
    await browser.close()
  }
  const again = client(await start())
  assert.equal((await get(again)).content, upgraded)
  assert.deepEqual((await get(again)).info.scenes, ['软件研发', '个人生产力'])
  assert.deepEqual((await again('library')).favorites, [target])
  assert.deepEqual(await again('drafts/' + draft.id), backup)
  assert.deepEqual([inbox, image].map(snapshot), before.slice(0, 2))
  assert.deepEqual([target, '.playbook/favorites.json'].map(snapshot), check)
  console.log(
    'TC-22 V1.0 → V1.1 → V1.0 → V1.1. Old reader image + source OK. Draft and favorites preserved. Inbox + image SHA-256 and mtime:',
    before.slice(0, 2),
  )
})
