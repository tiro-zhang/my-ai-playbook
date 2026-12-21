import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { chromium } from 'playwright'
import { write, header, fileList } from './transfer-fixture.mjs'
import { snapshots, story } from './snapshot-fixture.mjs'

const browser = await chromium.launch({ channel: 'chrome' })
const shots = fs.mkdtempSync(join(tmpdir(), 'playbook-v22-ui-'))
console.log('screenshots', shots)
const route = '/api/search/snapshots'
const path = 'skills/camera/two/guide.md'
const sample = '禁止多分镜剪辑'
const padding = '填充段落。\n\n'.repeat(65)
const unsafe =
  '\n\n<script>window.injected=true</script>\n\n![演示](https://example.invalid/secret.png)\n'
const wide =
  '\n\n| 甲 | 乙 |\n|---|---|\n|' +
  'x'.repeat(310) +
  '| B |\n\n' +
  '~~~sh\n' +
  'x'.repeat(350) +
  '\n~~~\n'
async function scenario(test, mobile = false) {
  if (process.argv.length > 2 && !process.argv.slice(2).includes(test.name)) return
  const f = snapshots()
  const base = await f.listen()
  const p = await browser.newPage({
    viewport: mobile ? { width: 375, height: 812 } : { width: 1440, height: 960 },
    hasTouch: mobile,
    isMobile: mobile,
    reducedMotion: 'reduce',
  })
  p.setDefaultTimeout(8000)
  await p.addInitScript(() => {
    window.writes = []
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text) => {
          window.writes.push(text)
        },
      },
    })
  })
  const errors = [],
    calls = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.route('**/*', (r) => {
    const req = r.request()
    if (!req.url().startsWith(base + '/')) {
      errors.push(req.url())
      return r.abort()
    }
    calls.push({
      path: req.url().slice(base.length),
      data: req.method() === 'POST' ? req.postDataJSON() : undefined,
    })
    return r.continue()
  })
  const button = (name, root = p) =>
    root.getByRole('button', { name, exact: typeof name === 'string' })
  async function activate(locator) {
    await locator.and(p.locator(':enabled')).waitFor()
    if (mobile) await locator.tap()
    else await locator.press('Enter')
  }
  const click = (name, root) => activate(button(name, root))
  async function shot(tag) {
    await p.screenshot({
      path: join(shots, test.name + '-' + tag + (mobile ? '-mobile' : '') + '.png'),
      fullPage: true,
    })
    assert.ok(
      await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      tag + ' 页面超宽',
    )
  }
  const open = async (hash = 'home') => {
    await p.goto(base + '/#' + hash)
    await p.getByText('本地库', { exact: true }).first().waitFor()
  }
  const located = (word) =>
    p.waitForFunction((word) => {
      const target = document.querySelector('.source-text .located,.paper .located')
      if (!target || target.textContent !== word) return false
      const box = target.getBoundingClientRect()
      const viewer = target
        .closest('.paper,.collection-reader,pre[tabindex]')
        ?.getBoundingClientRect()
      return (
        box.bottom > Math.max(0, viewer?.top || 0) &&
        box.top < Math.min(innerHeight, viewer?.bottom ?? innerHeight) &&
        box.left < innerWidth
      )
    }, word)
  const input = p.getByLabel('搜索全部内容', { exact: true })
  const plugins = p.locator('[data-source="plugins"]')
  const saved = p.locator('[data-source="collection"]')
  const list = p.locator('.plugin-page')
  const dialog = p.locator('dialog[open]')
  const tab = (name) => click(name, p.getByRole('group', { name: '搜索来源' }))
  try {
    await test({
      ...f,
      p,
      base,
      mobile,
      errors,
      calls,
      button,
      activate,
      click,
      shot,
      open,
      located,
      input,
      plugins,
      saved,
      list,
      dialog,
      tab,
    })
    assert.deepEqual(errors, [])
    assert.equal(await p.evaluate(() => window.injected), undefined)
    console.log('✓', test.name, mobile ? '375 touch' : '1440 keyboard')
  } catch (e) {
    await shot('failure').catch(() => {})
    console.log('failed', test.name, p.url(), errors)
    throw e
  } finally {
    await p.close()
    f.cleanup()
  }
}

async function unified(f) {
  const {
    p,
    open,
    input,
    click,
    activate,
    button,
    plugins,
    saved,
    list,
    tab,
    dialog,
    shot,
    located,
    calls,
  } = f
  const dir = f.plugin('story-kit')
  story(dir)
  write(
    join(dir, 'skills/camera/linked.md'),
    padding + '[文档](https://example.invalid/source-anchor)',
  )
  write(
    join(dir, path),
    '# 说明\n\n' +
      padding +
      '# 说明\n\n' +
      sample +
      '\n\n' +
      '分镜脚注\n'.repeat(12) +
      wide +
      unsafe,
  )
  await f.save()
  f.gh.add('one/demo/a/guide.md', '分镜说明')
  f.gh.add('one/demo/b/guide.md', '# 原样\n\n' + padding + '开源分镜文档' + wide + unsafe)
  await f.collect('one/demo')
  const personal = f.pack('library', 'video', '## 说明\n\n' + padding + '个人分镜正文')
  write(join(personal, 'a/guide.md'), '个人分镜附件')
  write(join(personal, 'b/guide.md'), '个人分镜示例')
  write(join(f.root, 'rules/创作.md'), '# 协作要求\n\n先确认分镜脚本。')
  write(join(f.root, 'inbox/记录.md'), '# 想法\n\n分镜笔记')
  const before = fileList(f.root)
  await open()
  await input.fill('   ')
  await input.dispatchEvent('compositionstart')
  await input.fill('分')
  await p.waitForTimeout(300)
  assert.equal(calls.filter((c) => c.path === route).length, 0)
  await input.dispatchEvent('compositionend')
  await input.fill('分镜')
  await plugins.getByText('3 条', { exact: true }).waitFor()
  await saved.getByText('1 条', { exact: true }).waitFor()
  await p.locator('.result-count').getByText('3 条', { exact: true }).waitFor()
  assert.deepEqual(await plugins.locator('.snapshot-title strong').allTextContents(), [
    'treatment',
    'sound',
    'camera',
  ])
  assert.match(await plugins.innerText(), /禁止多分镜剪辑/)
  await shot('groups')
  const count = calls.filter((c) => c.path === route).length
  await p.getByLabel('类型筛选').selectOption('Agent 规则')
  await p.locator('.result-count').getByText('1 条').waitFor()
  assert.equal(calls.filter((c) => c.path === route).length, count)
  await p.getByLabel('类型筛选').selectOption('Agent 规则')
  await p.locator('.result-count').getByText('3 条', { exact: true }).waitFor()
  await click('整理结果')
  await p.getByLabel('全选当前结果').check()
  assert.equal(await p.locator('.current-picked').innerText(), '当前已选 2/2')
  await tab('插件能力')
  assert.equal(await p.locator('.batch-strip,.result-count,[data-source="collection"]').count(), 0)
  await tab('全部')
  await p.getByText('当前已选 2/2').waitFor()
  await click('设置分类')
  await dialog.getByLabel('添加场景').fill('影视')
  const preview = p.waitForResponse('**/api/classification/preview')
  await click('预览分类', dialog)
  assert.deepEqual((await (await preview).json()).items.map((x) => x.path).sort(), [
    'rules/创作.md',
    'skills/video/SKILL.md',
  ])
  await click('取消', dialog)
  await dialog.waitFor({ state: 'hidden' })
  await p.keyboard.press('Escape')
  const entry = p.locator('.entry-spot').filter({ hasText: '个人分镜正文' })
  await activate(entry)
  await located('分镜')
  await click('返回列表', p.locator('.reading'))
  await entry.and(p.locator(':focus')).waitFor()
  await tab('插件能力')
  const description = plugins.locator('.snapshot-field').filter({ hasText: '分镜描述' })
  await activate(description)
  await located('分镜')
  assert.match(await list.locator('pre[tabindex]').textContent(), /分镜描述/)
  await click('返回搜索结果', list)
  await description.and(p.locator(':focus')).waitFor()
  await click(/展开更多命中/, plugins)
  await click(/更多位置/, plugins)
  await p.waitForFunction(
    () => document.querySelectorAll('[data-source="plugins"] .snapshot-hit').length >= 14,
  )
  const hit = plugins.locator('.snapshot-hit').filter({ hasText: 'two/guide.md' }).first()
  const pluginReads = calls.filter((c) => c.path === '/api/plugins/read').length
  await activate(hit)
  await located('分镜')
  assert.equal(calls.filter((c) => c.path === '/api/plugins/read').length, pluginReads + 1)
  await shot('plugin')
  await click('复制当前文件', list)
  assert.equal(
    await p.evaluate(() => window.writes.at(-1)),
    fs.readFileSync(join(dir, path), 'utf8'),
  )
  assert.equal(await list.locator('.source-list [aria-pressed=true]').innerText(), path)
  assert.ok(!(await p.evaluate(() => JSON.stringify(history.state).includes('禁止多分镜剪辑'))))
  await click('返回搜索结果', list)
  await hit.and(p.locator(':focus')).waitFor()
  assert.equal(await input.inputValue(), '分镜')
  assert.equal(await saved.count(), 0)
  await tab('开源收藏')
  await click(/展开更多命中/, saved)
  const source = saved.locator('.snapshot-hit').filter({ hasText: 'b/guide.md' })
  const collectionReads = calls.filter((c) => c.path === '/api/skill-collection/read').length
  await activate(source)
  await located('分镜')
  assert.equal(
    calls.filter((c) => c.path === '/api/skill-collection/read').length,
    collectionReads + 1,
  )
  await shot('collection')
  await click('复制当前文件', dialog)
  assert.equal(
    await p.evaluate(() => window.writes.at(-1)),
    '# 原样\n\n' + padding + '开源分镜文档' + wide + unsafe,
  )
  await click('源码', dialog)
  assert.match(await dialog.locator('pre[tabindex]').textContent(), /开源分镜文档/)
  assert.ok(!(await p.evaluate(() => JSON.stringify(history.state).includes('开源分镜文档'))))
  await p.goBack()
  await source.and(p.locator(':focus')).waitFor()
  await p.goForward()
  await located('分镜')
  await click('返回搜索结果', dialog)
  await source.and(p.locator(':focus')).waitFor()
  assert.deepEqual(fileList(f.root), before)
  assert.ok(!calls.some((c) => c.path.includes('/commit') || c.path.includes('/scan')))
  await tab('插件能力')
  await input.fill('source-anchor')
  const link = plugins.locator('.snapshot-hit').filter({ hasText: 'linked.md' })
  await activate(link)
  await located('source-anchor')
  assert.equal(await button('源码', list).getAttribute('aria-pressed'), 'true')
  await click('返回搜索结果', list)
  await link.and(p.locator(':focus')).waitFor()
  await click('清空搜索词')
  assert.equal(await p.locator('.snapshot-group').count(), 0)
}

async function versions(f) {
  const { p, open, click, activate, button, list, dialog, shot, located, calls } = f
  const dir = f.plugin('capture-kit', '1.0')
  story(dir)
  write(
    join(dir, 'skills/camera/a-long-directory-for-boundary-checks/old/only.txt'),
    '旧版分镜短句\n'.repeat(2),
  )
  const updated = f.plugin('capture-kit', '2.0')
  write(join(updated, 'skills/camera/SKILL.md'), header('camera', '新版分镜说明'))
  const items = await f.save()
  const old = items.find((x) => x.version === '1.0')
  for (const { id, revision, version } of items)
    f.api.notes({
      id,
      revision,
      category: version === '1.0' ? '旧库' : '新库',
      tags: ['录音'],
      note: '元数据词',
    })
  const before = fileList(f.root)
  const tools = fileList(f.home)
  const find = list.getByLabel('搜索插件')
  const category = list.getByLabel('按分类筛选')
  const tab = (name) => click(name, list)
  await open('plugins')
  await list.getByText(/1 个插件 · 2 份快照/).waitFor()
  await tab('按 Skill')
  await list.getByText(/3 个内部 Skill/).waitFor()
  await tab(/展开版本/)
  const title = list.locator('[data-member="skills/camera/SKILL.md"][data-plugin="' + old.id + '"]')
  await activate(title)
  await list
    .locator('.source-list [aria-pressed=true]')
    .filter({ hasText: 'skills/camera/SKILL.md' })
    .waitFor()
  assert.equal(p.url(), f.base + '/#plugins/' + old.id)
  await p.goBack()
  await title.and(p.locator(':focus')).waitFor()
  await shot('versions')
  await tab('按插件')
  await button(/展开版本/, list).waitFor()
  await tab('按 Skill')
  await title.waitFor()
  await category.selectOption('旧库')
  await find.fill('元数据词')
  await list.getByText('没有匹配的 Skill').waitFor()
  await tab('切回按插件')
  await list.getByText(/1 个插件 · 1 份快照/).waitFor()
  const note = list.locator('.snapshot-field').filter({ hasText: '元数据词' })
  await activate(note)
  assert.equal(await list.locator('.collection-notes[open] textarea').inputValue(), '元数据词')
  await tab('返回插件库')
  await note.and(p.locator(':focus')).waitFor()
  await find.fill('旧版分镜短句')
  await list.getByText(/命中 Skill · camera/).waitFor()
  await tab('按 Skill')
  assert.equal(await category.inputValue(), '旧库')
  assert.equal(await find.inputValue(), '旧版分镜短句')
  await click(/展开更多命中/, list)
  const hit = list.locator('.snapshot-hit').nth(1)
  await activate(hit)
  await located('旧版分镜短句')
  await p.keyboard.press('Control+k')
  await f.input.fill('分镜')
  await f.plugins.getByText(/3 条/).waitFor()
  await p.keyboard.press('Escape')
  await located('旧版分镜短句')
  await tab('提取 Skill')
  await dialog
    .getByText(/capture-kit · 1\.0/)
    .first()
    .waitFor()
  await dialog.getByRole('checkbox', { name: /camera/ }).check()
  await click('预览提取（1）', dialog)
  await button('确认提取', dialog).waitFor()
  await p.keyboard.press('Escape')
  await button('提取 Skill', list).and(p.locator(':focus')).waitFor()
  await tab('安装与同步')
  await dialog.getByText(/安装整个插件包/).waitFor()
  await dialog.getByRole('checkbox', { name: /Cursor/ }).check()
  await click('预览安装', dialog)
  await button('返回选择', dialog).waitFor()
  await p.keyboard.press('Escape')
  await button('安装与同步', list).and(p.locator(':focus')).waitFor()
  assert.deepEqual(fileList(f.root), before)
  assert.deepEqual(fileList(f.home), tools)
  await tab('返回插件库')
  await hit.and(p.locator(':focus')).waitFor()
  assert.equal(await button('按 Skill', list).getAttribute('aria-pressed'), 'true')
  assert.equal(await category.inputValue(), '旧库')
  assert.ok(
    !calls
      .filter((x) => x.path === route && x.data.query !== '分镜')
      .some((x) => x.data.source !== 'plugins'),
  )
  await activate(hit)
  await located('旧版分镜短句')
  await tab('提取 Skill')
  const pick = dialog.getByRole('checkbox', { name: /camera/ })
  assert.ok(!(await pick.isChecked()))
  await pick.check()
  await click('预览提取（1）', dialog)
  await click('确认提取', dialog)
  await dialog.getByText('已新增', { exact: true }).waitFor()
  await click('返回详情', dialog)
  await dialog.waitFor({ state: 'hidden' })
  assert.ok(fs.existsSync(join(f.root, 'skills/camera/SKILL.md')))
  assert.deepEqual(fileList(f.home), tools)
  assert.equal(calls.filter((c) => c.path === '/api/plugins/extract/commit').length, 1)
  await p.keyboard.press('Control+k')
  await f.input.fill('camera')
  await f.plugins.getByText('1 条', { exact: true }).waitFor()
  await p.locator('.result-count').getByText('1 条', { exact: true }).waitFor()
  await button(/展开版本/, f.plugins).waitFor()
  assert.equal(await p.locator('[data-path="skills/camera/SKILL.md"]').count(), 1)
}

async function catalog(f) {
  const { list, click, open, p, shot, calls } = f
  for (const [name, total] of [
    ['large', 60],
    ['small', 4],
  ]) {
    const dir = f.plugin(name)
    for (let n = 0; n < total; n++) {
      const slug = 'record-' + n
      write(join(dir, 'skills', slug, 'SKILL.md'), header(slug, '测试条目'))
      write(join(dir, 'skills', slug, 'references/guide.md'), '# 组合文档\n\n批量命中')
    }
  }
  f.plugin('mcp-only', '2', { mcpServers: {} })
  await f.save()
  await open('plugins')
  await list.getByText(/3 个插件 · 3 份快照/).waitFor()
  await click('按 Skill', list)
  await list.getByText(/64 个内部 Skill/).waitFor()
  assert.equal(await list.locator('[data-member]').count(), 64)
  assert.equal(calls.filter((c) => c.path === route).length, 0)
  const start = Date.now()
  const find = list.getByLabel('搜索插件')
  await find.fill('批量命中')
  await p.waitForFunction(() => document.querySelector('.plugin-page .snapshot-hit'))
  const first = Date.now() - start
  await p.waitForFunction(() => !document.querySelector('.plugin-page .snapshot-status'))
  assert.equal(await list.locator('.snapshot-hit').count(), 64)
  console.log(
    '3 packs · 64 Skills · 128 docs · first',
    first,
    'ms · complete',
    Date.now() - start,
    'ms · pages',
    calls.filter((c) => c.path === route).length,
  )
  await click('按插件', list)
  await list.getByText(/2 个插件 · 2 份快照/).waitFor()
  await find.fill('mcp')
  await list.getByText(/1 个插件 · 1 份快照/).waitFor()
  await click('按 Skill', list)
  await list.getByText('没有匹配的 Skill').waitFor()
  await shot('empty')
  await click('切回按插件', list)
  await click(/^mcp-only/, list)
  await list.getByText('文件目录').waitFor()
  assert.ok(await f.button('提取 Skill', list).isDisabled())
  await click('返回插件库', list)
  await list.getByLabel('搜索插件').waitFor()
  await click(/Skills/, p.locator('.asset-index'))
  assert.equal(await p.getByLabel('当前列表内搜索').inputValue(), '')
  await p.goBack()
  assert.equal(await find.inputValue(), 'mcp')
  assert.ok(calls.filter((x) => x.path === route).every((x) => x.data.source === 'plugins'))
  assert.ok(!calls.some((x) => x.path.includes('/scan') || x.path.includes('/commit')))
}

async function recovery(f) {
  const { p, open, input, click, activate, tab, plugins, saved, calls, shot } = f
  const dir = f.plugin('studio')
  story(dir)
  f.plugin('broken')
  const rows = await f.save()
  const old = rows.find((x) => x.name === 'studio')
  const invalid = f.location(rows.find((x) => x.name === 'broken'))
  write(join(invalid, 'README.md'), '有误分镜')
  f.gh.add('one/demo/file.md', '收藏分镜')
  const [row] = await f.collect('one/demo')
  const personal = join(f.root, 'rules/协作.md')
  write(personal, '# 规则\n\n个人分镜')
  let outage = 500,
    release
  const held = new Promise((resolve) => {
    release = resolve
  })
  await p.route('**' + route, async (r) => {
    const { source, query } = r.request().postDataJSON()
    if (query === '旧查询') {
      await held
      return r.fulfill({ json: { items: [], issues: ['迟到响应'] } }).catch(() => {})
    }
    if (outage && source === 'collection') {
      return r.fulfill({ status: outage, json: { error: '模拟不可用' } })
    }
    return r.fallback()
  })
  await open()
  const slow = p.waitForRequest(
    (r) => r.url().endsWith(route) && r.postDataJSON().query === '旧查询',
  )
  await input.fill('旧查询')
  await slow
  await input.fill('分镜')
  await saved.getByText(/模拟不可用/).waitFor()
  await plugins.getByText(/部分未检索/).waitFor()
  assert.equal(await plugins.locator('.snapshot-title').count(), 3)
  assert.equal(await p.locator('.entry-spot').count(), 1)
  assert.equal(await p.getByText('没有符合条件的条目').count(), 0)
  release()
  await shot('recovery')
  const prior = calls.filter((c) => c.path === route && c.data.source === 'plugins').length
  outage = 404
  await click('重新检索', saved)
  await saved.getByText(/请重启本机工作台/).waitFor()
  outage = 0
  await click('重新检索', saved)
  await saved.locator('.snapshot-hit').waitFor()
  assert.equal(await p.getByText(/迟到响应/).count(), 0)
  assert.equal(calls.filter((c) => c.path === route && c.data.source === 'plugins').length, prior)
  fs.rmSync(join(invalid, 'README.md'))
  await click('重新检索', plugins)
  await plugins.getByText('3 条', { exact: true }).waitFor()
  fs.renameSync(f.location(old), join(f.home, 'archived'))
  await activate(plugins.locator('.snapshot-hit').last())
  await plugins.getByText(/内容已变化/).waitFor()
  await click('重新检索', plugins)
  await plugins.getByText('已找到 0 条', { exact: true }).waitFor()
  await plugins.getByText(/部分未检索/).waitFor()
  fs.renameSync(join(f.root, '.playbook/plugins', old.id), join(f.home, 'archived-record'))
  await click('重新检索', plugins)
  await plugins.getByText('0 条', { exact: true }).waitFor()
  await plugins.locator('h2:focus').waitFor()
  assert.equal(await p.locator('.plugin-page').count(), 0)
  write(join(f.root, 'open-source-skills', row.id, 'package/demo/file.md'), 'changed')
  await activate(saved.locator('.snapshot-hit'))
  await saved.getByText(/内容已变化/).waitFor()
  assert.equal(await p.locator('dialog[open]').count(), 0)
  write(personal, '# 另一条记录')
  await activate(p.locator('.entry-spot'))
  await p.locator('.hit-failure').waitFor()
  assert.equal(await input.inputValue(), '分镜')
  assert.equal(await p.locator('.paper').count(), 0)
  const visits = await p.evaluate(() =>
    Object.keys(localStorage)
      .filter((k) => k.startsWith('visits-'))
      .map((k) => localStorage[k]),
  )
  assert.deepEqual(visits, [])
  await tab('个人资料')
  await click('重新检索', p.locator('.entry-hits'))
  await p.getByText('没有符合条件的条目').waitFor()
  assert.ok(!calls.some((x) => x.path.includes('/commit')))
}

async function switchLibrary(f) {
  const { p, input, open, activate, click, plugins, saved, tab } = f
  story(f.plugin('studio'))
  await f.save()
  f.gh.add('one/demo/intro.txt', '收藏分镜')
  await f.collect('one/demo')
  const db = f.db.list()
  await open()
  await input.fill('分镜')
  await saved.getByText('1 条', { exact: true }).waitFor()
  await plugins.getByText('3 条', { exact: true }).waitFor()
  let release
  const held = new Promise((resolve) => {
    release = resolve
  })
  await p.route(
    '**/api/plugins/read',
    async (r) => {
      const response = await r.fetch()
      await held
      await r.fulfill({ response }).catch(() => {})
    },
    { times: 1 },
  )
  const reading = p.waitForRequest('**/api/plugins/read')
  await activate(plugins.locator('.snapshot-hit').last())
  await reading
  await tab('开源收藏')
  release()
  await activate(saved.locator('.snapshot-hit'))
  await f.located('分镜')
  await p.route('**/api/library', (r) =>
    r.fulfill({ json: { ...db, libraryId: 'a-different-book' } }),
  )
  await p.evaluate(() => window.dispatchEvent(new Event('focus')))
  await p.locator('dialog[open]').waitFor({ state: 'hidden' })
  assert.equal(await p.locator('.snapshot-card,.plugin-page,.located').count(), 0)
  assert.equal(await input.inputValue(), '')
  await p.goBack()
  await p.waitForFunction(
    () => !location.hash.includes('plugins') && history.state.playbook.owner === 'a-different-book',
  )
  assert.equal(await p.locator('.snapshot-card,.plugin-page,.located').count(), 0)
  await p.goForward()
  await p.waitForFunction(() => history.state?.playbook?.owner === 'a-different-book')
  assert.equal(await p.locator('dialog[open],.snapshot-card,.plugin-page,.located').count(), 0)
  assert.equal(await input.inputValue(), '')
  await click('工作台', p.locator('nav'))
  assert.equal(await input.inputValue(), '')
}

async function hiddenScan(f) {
  const { p, open, list, dialog, click, button } = f
  f.plugin('service-only', '1', { mcpServers: {} })
  await f.save()
  await open('plugins')
  await click('按 Skill', list)
  await list.getByText('暂无内部 Skill').waitFor()
  await click('切回按插件', list)
  await click('按 Skill', list)
  f.plugin('new-service', '2', { mcpServers: {} })
  await click('扫描插件', list)
  await click('开始扫描', dialog)
  await dialog.getByRole('checkbox', { name: /new-service/ }).check()
  await click('核对所选（1）', dialog)
  await click('确认收录', dialog)
  await dialog.getByText('已新增', { exact: true }).waitFor()
  await click('返回插件库', dialog)
  await click('查看全部插件', list)
  await button(/new-service/, list).waitFor()
  assert.equal(await button('按插件', list).getAttribute('aria-pressed'), 'true')
  await list.getByText(/2 个插件 · 2 份快照/).waitFor()
  assert.equal(await p.locator('dialog[open]').count(), 0)
}

try {
  for (const mobile of [false, true]) await scenario(unified, mobile)
  for (const mobile of [false, true]) await scenario(versions, mobile)
  await scenario(catalog)
  await scenario(recovery)
  await scenario(switchLibrary)
  await scenario(hiddenScan)
} finally {
  await browser.close()
}
