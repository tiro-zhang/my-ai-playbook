import assert from 'node:assert/strict'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { pluginLibrary } from '../server/plugin-library.mjs'
import { fixture, write, header, fileList } from './transfer-fixture.mjs'
import { github, url } from './github-fixture.mjs'
const shots = fs.mkdtempSync(join(tmpdir(), 'playbook-plugins-ui-'))
console.log('screenshots', shots)
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  await navigation(browser)
  await cancelScans(browser)
  for (const mobile of [false, true]) {
    const gh = github()
    gh.add(
      'one/.claude-plugin/plugin.json',
      JSON.stringify({ name: 'git-only', version: '2.0.0', mcpServers: {} }),
    )
    const f = fixture(undefined, gh.run)
    const data = join(f.home, '.codex/plugins/cache/example/guide-kit/1.0.0')
    const meta = {
      name: 'guide-kit',
      version: '1.0.0',
      description: '工作流指南和可独立使用的 Skill。',
      skills: './skills/',
      mcpServers: './.mcp.json',
    }
    for (const tool of ['codex', 'cursor'])
      write(join(data, '.' + tool + '-plugin/plugin.json'), JSON.stringify(meta))
    write(join(data, 'README.md'), '# 插件阅读示例\n\n![禁止图片](https://example.invalid/a.jpg)')
    write(join(data, 'digits.bin'), Buffer.from([1, 0, 3]))
    for (const name of ['take-one', 'take-two', 'leave-it'])
      write(join(data, 'skills', name, 'SKILL.md'), header(name))
    f.pack('library', 'take-two', 'Personal')
    const base = await f.listen()
    const page = await browser.newPage({
      viewport: mobile ? { width: 375, height: 844 } : { width: 1440, height: 960 },
      isMobile: mobile,
      hasTouch: mobile,
      reducedMotion: 'reduce',
    })
    page.setDefaultTimeout(6500)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('request', (r) => {
      if (!r.url().startsWith(base + '/')) errors.push(r.url())
    })
    const view = page.locator('.plugin-page')
    const select = async (name) => {
      if (mobile) await click('切换侧栏', page)
      await click(name, page.locator('.asset-index'))
    }
    const dlg = page.locator('dialog[open]')
    const button = (name, root = dlg) =>
      root.getByRole('button', { name, exact: typeof name === 'string' })
    const hit = (loc) => (mobile ? loc.tap() : loc.click())
    const click = (name, root) => hit(button(name, root))
    const check = (name) => hit(dlg.getByRole('checkbox', { name }))
    const shot = async (tag) => {
      await page.screenshot({
        path: join(shots, (mobile ? 'mobile' : 'desktop') + '-' + tag + '.png'),
      })
      assert.ok(
        await ((await dlg.count()) ? dlg : view).evaluate((d) =>
          [d, ...d.querySelectorAll('.manage-body,.manage-footer')].every(
            (n) => n.scrollWidth <= n.clientWidth + 2,
          ),
        ),
        tag + ' overflow',
      )
    }
    try {
      await page.goto(base + '/#all')
      await click('高级管理', page.locator('.asset-tools'))
      await click('插件库', dlg)
      await view.getByText('还没有收录插件').waitFor()
      assert.equal(await dlg.count(), 0)
      assert.equal(await button('资产库', page).getAttribute('aria-current'), 'page')
      assert.equal(new URL(page.url()).hash, '#plugins')
      await shot('empty')
      await click('扫描插件', view)
      await dlg.getByLabel('GitHub 链接').fill(url)
      await click('开始扫描')
      await dlg.getByText('2 个候选').waitFor()
      await check(/guide-kit/)
      await dlg.getByLabel('筛选插件').fill('git-only')
      await click('全选当前结果')
      await click('核对所选（2）')
      await shot('confirm')
      await click('返回选择')
      assert.equal(fs.existsSync(join(f.root, '.playbook/plugins')), false)
      await dlg.getByLabel('筛选插件').fill('')
      await shot('scan')
      await click('核对所选（2）')
      await click('确认收录')
      await dlg.getByText('已新增').first().waitFor()
      await click('返回插件库')
      gh.offline = true
      fs.rmSync(data, { recursive: true })
      const inView = (name) => click(name, view)
      await button(/guide-kit/, view).waitFor()
      await shot('library')
      await inView(/git-only/)
      await view.getByText('文件目录').waitFor()
      assert.ok(await button('提取 Skill', view).isDisabled())
      await inView('安装与同步')
      await click('返回详情')
      await inView('返回插件库')
      await view.getByLabel('搜索插件').fill('not-found')
      await inView('清除筛选')
      await view.getByLabel('搜索插件').fill('take-one')
      assert.equal(await button(/git-only/, view).count(), 0)
      await inView(/guide-kit/)
      await view.getByRole('heading', { name: '插件阅读示例' }).waitFor()
      await shot('read')
      assert.match(page.url(), /#plugins\/[a-f0-9]{64}$/)
      await page.reload()
      await view.getByText('文件目录').waitFor()

      await inView('源码')
      await view.getByText(/禁止图片/).waitFor()
      await inView('digits.bin')
      await view.getByText(/二进制文件/).waitFor()
      await click('全库搜索', page)
      await page.getByLabel('搜索全部内容').fill('take-one')
      await page.keyboard.press('Escape')
      await view.getByText(/二进制文件/).waitFor()
      await hit(view.locator('summary').filter({ hasText: '分类与备注' }))
      await view.getByLabel('分类', { exact: true }).fill('编程')
      await view.getByLabel('标签').fill('研究, 示例')
      await view.getByLabel('个人备注').fill('离线核对')
      await inView('保存备注')
      await view.getByText(/已保存/).waitFor()
      await inView('返回插件库')
      await button(/guide-kit/, view)
        .and(page.locator(':focus'))
        .waitFor()
      assert.equal(await view.getByLabel('搜索插件').inputValue(), 'take-one')
      for (const term of ['编程', '研究', '离线核对']) {
        await view.getByLabel('搜索插件').fill(term)
        await button(/guide-kit/, view).waitFor()
      }
      await inView(/guide-kit/)
      await inView('提取 Skill')
      await check(/take-one/)
      await check(/take-two/)
      await click('预览提取（2）')
      await dlg.getByText('存在差异，默认跳过').waitFor()
      await shot('extract')
      await click('确认提取')
      await dlg.getByText('已跳过').waitFor()
      assert.ok(fs.existsSync(join(f.root, 'skills/take-one/SKILL.md')))
      assert.match(fs.readFileSync(join(f.root, 'skills/take-two/SKILL.md'), 'utf8'), /Personal/)
      assert.ok(!fs.existsSync(join(f.root, 'skills/leave-it')))
      await click('返回详情')
      await button('提取 Skill', view).and(page.locator(':focus')).waitFor()
      await inView('安装与同步')
      await check('Cursor')
      await check('Codex')
      await click('预览安装')
      await dlg.getByText(/Cursor · 待手动安装/).waitFor()
      await dlg.getByText(/Codex · 将安装/).waitFor()
      await shot('install')
      await click('返回选择')
      await click('返回详情')
      await inView('返回插件库')
      await select(/^Skills/)
      assert.equal(
        await page.locator('.skill-shortcuts').getByRole('button', { name: '插件库' }).count(),
        0,
      )
      await click('高级管理', page.locator('.asset-tools'))
      await click('插件库', dlg)
      await view.getByText(/2 份快照/).waitFor()
      await page.goBack()
      await click('导入', page)
      await click('扫描插件', page)
      await dlg.getByRole('heading', { name: '扫描插件' }).waitFor()
      if (!mobile) assert.ok(await dlg.locator('h2').evaluate((e) => e === document.activeElement))
      await page.keyboard.press('Escape')
      await dlg.waitFor({ state: 'hidden' })
      if (!mobile) await button('导入', page).and(page.locator(':focus')).waitFor()
      assert.deepEqual(errors, [])
      console.log(mobile ? 'mobile OK' : 'desktop OK')
    } catch (e) {
      console.log(
        (
          await page
            .locator('body')
            .innerText({ timeout: 800 })
            .catch(() => '')
        )?.slice(0, 1250),
      )
      await page.screenshot({ path: join(shots, 'error.png') })
      throw e
    } finally {
      await page.close()
      f.cleanup()
    }
  }
} finally {
  await browser.close()
}

// Use real saved versions and file reads, intercept only the failure being exercised.
async function navigation(browser) {
  const f = fixture()
  const lib = pluginLibrary(f.root, { home: f.home })
  const page = await browser.newPage({
    viewport: { width: 1440, height: 780 },
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(5000)
  const calls = [],
    errors = []
  page.on('request', (request) => calls.push(new URL(request.url()).pathname))
  page.on('pageerror', (e) => errors.push(e.message))
  const view = page.locator('.plugin-page')
  const find = page.getByLabel('搜索插件')
  const category = page.getByLabel('按分类筛选')
  const button = (name, root = view) =>
    root.getByRole('button', { name, exact: typeof name === 'string' })
  const openPlugins = async () => {
    await button('高级管理', page.locator('.asset-tools')).press('Enter')
    await button('插件库', page.locator('dialog[open]')).press('Enter')
  }
  const old = button(/notes-kit · 1\.0\.0/)
  const notes = view.locator('summary').filter({ hasText: '分类与备注' })
  const selectedFile = view.getByText('旧版附录', { exact: true })
  const text = page.getByLabel('当前列表内搜索')
  const { scan, preview, commit, release, list } = lib.actions
  async function save(version, body) {
    const path = join(f.home, 'demo', 'notes-kit')
    write(join(path, 'plugin.json'), JSON.stringify({ name: 'notes-kit', version, mcpServers: {} }))
    write(join(path, 'README.md'), '# ' + body)
    write(join(path, 'guide.md'), '# ' + body + '附录\n\n' + '很长的正文\n\n'.repeat(80))
    const { ticket, items } = await scan({ custom: 'demo' })
    const { token } = preview({ ticket, ids: items.map((x) => x.id) })
    assert.equal(commit({ token }).results[0].status, 'created')
    release({ ticket })
    return items[0].id
  }
  try {
    f.pack('library', 'personal', '# Personal')
    const first = await save('1.0.0', '旧版')
    const second = await save('2.0.0', '新版')
    for (const { id, revision } of list({}).items)
      lib.actions.notes({ id, revision, category: '工具', tags: [], note: '可复用' })
    const snapshots = join(f.root, '.playbook/plugins')
    const baseline = fileList(snapshots)
    const base = await f.listen()
    await page.goto(base + '/#all')
    await text.fill('personal')
    assert.ok(!calls.includes('/api/plugins/list'))
    await page.route(
      '**/api/plugins/list',
      (r) => r.fulfill({ status: 500, json: { error: '模拟读取中断' } }),
      { times: 1 },
    )
    await openPlugins()
    await view.getByText(/模拟读取中断/).waitFor()
    assert.equal(await view.getByText('还没有收录插件').count(), 0)
    await button('重试').press('Enter')
    await button(/展开版本/).waitFor()
    assert.equal(await old.count(), 0)
    assert.equal(await view.locator('[data-plugin]').count(), 1)
    assert.equal(await button('资产库', page).getAttribute('aria-current'), 'page')
    assert.match(await view.locator('[data-plugin]').first().innerText(), /2\.0\.0/)
    const from = calls.length
    await find.fill('可复用')
    await category.selectOption('工具')
    await button(/展开版本/).press('Enter')
    assert.equal(await view.locator('[data-plugin]').count(), 2)
    await old.press('Enter')
    await view.getByText('旧版', { exact: true }).waitFor()
    assert.equal(page.url(), base + '/#plugins/' + first)
    await button('guide.md').press('Enter')
    await selectedFile.waitFor()
    assert.ok(!calls.slice(from).includes('/api/assets/skill-document-search'))
    await view.locator('.collection-reader').evaluate((n) => {
      n.scrollTop = 160
    })
    await page.keyboard.press('Control+k')
    await page.getByLabel('搜索全部内容').fill('notes-kit')
    assert.equal(await page.locator('.asset-row').count(), 0)
    await page.keyboard.press('Escape')
    await selectedFile.waitFor()
    assert.equal(await view.locator('.collection-reader').evaluate((n) => n.scrollTop), 160)
    await button('返回插件库').press('Enter')
    await old.and(page.locator(':focus')).waitFor()
    assert.equal(await category.inputValue(), '工具')
    assert.equal(await find.inputValue(), '可复用')
    await page.goBack()
    assert.equal(await text.inputValue(), 'personal')
    await page.goForward()
    await old.waitFor()
    await page.goForward()
    await selectedFile.waitFor()
    assert.deepEqual(fileList(snapshots), baseline)

    const other = await browser.newPage()
    other.setDefaultTimeout(5000)
    try {
      await other.goto(base + '/#plugins/' + first)
      await other.getByText('旧版', { exact: true }).waitFor()
      await notes.click()
      await view.getByLabel('个人备注').fill('修改完成')
      await button('保存备注').click()
      await view.getByText(/已保存/).waitFor()
      await other.locator('.plugin-page summary').filter({ hasText: '分类与备注' }).click()
      await other.getByLabel('个人备注').fill('另一窗口')
      await button('保存备注', other).click()
      await other.getByRole('alert').waitFor()
      assert.equal(await other.getByLabel('个人备注').inputValue(), '另一窗口')
      assert.equal(list({}).items.find((row) => row.id === first).note, '修改完成')
    } finally {
      await other.close()
    }
    await page.goBack()
    await view.getByText('原快照已不在当前结果中').waitFor()
    await view.locator('h1:focus').waitFor()
    assert.equal(await find.inputValue(), '可复用')
    assert.equal(await old.count(), 0)
    assert.equal(await view.locator('[data-plugin]').count(), 1)

    // A late response for the old version must not replace the newly opened one.
    await find.fill('')
    await button(/展开版本/).click()
    let resumeRead
    const held = new Promise((resolve) => {
      resumeRead = resolve
    })
    await page.route(
      '**/api/plugins/read',
      async (route) => {
        await held
        await route.fulfill({ json: lib.actions.read({ id: first }) }).catch(() => {})
      },
      { times: 1 },
    )
    const requested = page.waitForRequest('**/api/plugins/read')
    await old.click()
    await requested
    await page.goBack()
    await button(/notes-kit · 2\.0\.0/).click()
    await view.getByText('新版', { exact: true }).waitFor()
    resumeRead()
    await button('guide.md').click()
    await view.getByText('新版附录', { exact: true }).waitFor()
    assert.equal(page.url(), base + '/#plugins/' + second)
    await button('返回插件库').click()
    await find.waitFor()

    write(join(snapshots, first, 'package', 'README.md'), '内容已更改')
    await page.reload()
    await view.getByRole('alert').first().waitFor()
    await button(/notes-kit · 2\.0\.0/).waitFor()
    for (const id of [first, 'z', 'a'.repeat(64)]) {
      await page.goto(base + '/#plugins/' + id)
      await view.getByText(/插件快照不可用/).waitFor()
      assert.equal(await button('安装与同步').count(), 0)
      await button('返回插件库').click()
      await find.waitFor()
    }
    await page.goto(base + '/#plugins/' + second)
    await view.getByText('新版', { exact: true }).waitFor()
    await page.route('**/api/library', (route) =>
      route.fulfill({ json: { ...f.db.list(), libraryId: 'other-book' } }),
    )
    await button('刷新资料库', page).click()
    await find.waitFor()
    assert.equal(await find.inputValue(), '')
    assert.equal(new URL(page.url()).hash, '#plugins')
    assert.deepEqual(errors, [])
    console.log('插件导航、同名快照、搜索返回、并发备注、异常与切库 OK')
  } finally {
    await page.close()
    lib.close()
    f.cleanup()
  }
}

// The browser can leave an open dialog while a local scan is still in flight.
async function cancelScans(browser) {
  const f = fixture()
  const p = await browser.newPage()
  p.setDefaultTimeout(5000)
  const button = (name, scope = p) => scope.getByRole('button', { name, exact: true })
  const dlg = p.locator('dialog[open]')
  const empty = p.getByText('还没有收录插件')
  let resume
  const hold = new Promise((r) => {
    resume = r
  })
  try {
    write(
      join(f.home, '.codex/plugins/cache/sample/.codex-plugin/plugin.json'),
      JSON.stringify({ name: 'demo', version: '1.0.0' }),
    )
    const initial = fileList(f.home)
    await p.goto((await f.listen()) + '/#all')
    await button('高级管理', p.locator('.asset-tools')).click()
    await button('插件库', dlg).click()
    await empty.waitFor()
    await button('扫描插件').click()
    await p.route(
      '**/api/plugins/scan',
      async (r) => {
        const response = await r.fetch()
        await hold
        await r.fulfill({ response })
      },
      { times: 1 },
    )
    const pending = p.waitForRequest('**/api/plugins/scan')
    await button('开始扫描', dlg).click()
    await pending
    await p.goBack()
    await button('导入').waitFor()
    const released = p.waitForResponse('**/api/plugins/release')
    resume()
    assert.equal((await (await released).json()).released, true)
    await p.goForward()
    await empty.waitFor()
    await p
      .locator('.asset-index')
      .getByRole('button', { name: /^Skills/ })
      .click()
    await button('导入').click()
    await button('扫描插件').click()
    await button('开始扫描', dlg).click()
    await dlg.getByText('1 个候选').waitFor()
    await button('全选当前结果', dlg).click()
    await button('核对所选（1）', dlg).click()
    await button('确认收录', dlg).waitFor()
    const cancelled = p.waitForResponse('**/api/plugins/cancel')
    await p.goBack()
    await empty.waitFor()
    assert.ok((await cancelled).ok())
    assert.equal(await dlg.count(), 0)
    assert.equal(fs.existsSync(join(f.root, '.playbook/plugins')), false)
    assert.deepEqual(fileList(f.home), initial)
    console.log('浏览器后退释放晚到的扫描结果、关闭导入面板并撤销预览 OK')
  } finally {
    resume()
    await p.close()
    f.cleanup()
  }
}
