import assert from 'node:assert/strict'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { fixture, write, header } from './transfer-fixture.mjs'
import { github, url } from './github-fixture.mjs'
const shots = fs.mkdtempSync(join(tmpdir(), 'playbook-plugins-ui-'))
console.log('screenshots', shots)
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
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
      viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 960 },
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
        await dlg.evaluate((d) =>
          [d, ...d.querySelectorAll('.manage-body,.manage-footer')].every(
            (n) => n.scrollWidth <= n.clientWidth + 2,
          ),
        ),
        tag + ' overflow',
      )
    }
    try {
      await page.goto(base + '/#all')
      await click('管理', page)
      await click('插件库', page)
      await dlg.getByText('还没有收录插件').waitFor()
      await click('扫描插件')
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
      await button(/guide-kit/).waitFor()
      await shot('library')
      await dlg.getByLabel('搜索插件').fill('take-one')
      assert.equal(await button(/git-only/).count(), 0)
      await click(/guide-kit/)
      await dlg.getByRole('heading', { name: '插件阅读示例' }).waitFor()
      await shot('read')
      await click('源码')
      await dlg.getByText(/禁止图片/).waitFor()
      await click('digits.bin')
      await dlg.getByText(/二进制文件/).waitFor()
      await hit(dlg.locator('summary').filter({ hasText: '分类与备注' }))
      await dlg.getByLabel('分类', { exact: true }).fill('编程')
      await dlg.getByLabel('标签').fill('研究, 示例')
      await dlg.getByLabel('个人备注').fill('离线核对')
      await click('保存备注')
      await dlg.getByText(/已保存/).waitFor()
      await click('返回插件库')
      for (const term of ['编程', '研究', '离线核对']) {
        await dlg.getByLabel('搜索插件').fill(term)
        await button(/guide-kit/).waitFor()
      }
      await click(/guide-kit/)
      await click('提取 Skill')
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
      await click('安装与同步')
      await check('Cursor')
      await check('Codex')
      await click('预览安装')
      await dlg.getByText(/Cursor · 待手动安装/).waitFor()
      await dlg.getByText(/Codex · 将安装/).waitFor()
      await shot('install')
      await click('返回选择')
      await click('返回详情')
      await click('返回插件库')
      await click('关闭')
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
      console.log((await dlg.textContent({ timeout: 800 }).catch(() => ''))?.slice(0, 1250))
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
