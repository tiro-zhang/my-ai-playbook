import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { chromium } from 'playwright'
import { fixture, fileList } from './transfer-fixture.mjs'
import { github, url } from './github-fixture.mjs'

const shots = fs.mkdtempSync(join(tmpdir(), 'playbook-collection-'))
console.log('screenshots', shots)
const browser = await chromium.launch({ channel: 'chrome', headless: true })
async function exercise(mobile) {
  const gh = github()
  gh.add('broken/SKILL.md', '缺少文件头')
  const f = fixture(undefined, gh.run)
  const base = await f.listen()
  const page = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 960 },
    isMobile: mobile,
    hasTouch: mobile,
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (!r.url().startsWith(base + '/')) errors.push(r.url())
  })
  const dlg = page.locator('dialog[open]')
  const hit = (loc) => (mobile ? loc.tap() : loc.click())
  const btn = (name, root = dlg) =>
    root.getByRole('button', { name, exact: typeof name === 'string' })
  const click = (name, root) => hit(btn(name, root))
  const shot = async (name) => {
    await page.screenshot({
      path: join(shots, (mobile ? 'mobile' : 'desktop') + '-' + name + '.png'),
    })
    assert.ok(
      await dlg.evaluate(
        (d) =>
          d.scrollWidth <= d.clientWidth + 1 &&
          !Array.from(d.querySelectorAll('.manage-body,.manage-footer')).some(
            (n) => n.scrollWidth > n.clientWidth + 2,
          ),
      ),
    )
  }
  try {
    await page.goto(base + '/#all')
    await click('管理', page)
    await click('开源收藏', page)
    await click('从 GitHub 收藏')
    const link = dlg.getByLabel('GitHub 链接')
    await link.fill(url + '/tree/main/one/demo')
    await click('解析链接')
    await dlg.getByText('1 个候选').waitFor()
    assert.equal(await dlg.getByRole('checkbox').count(), 1)
    await link.fill(url)
    await click('解析链接')
    await dlg.getByText('4 个候选').waitFor()
    assert.ok(await btn('核对所选').isDisabled())
    const filter = dlg.getByLabel('筛选候选')
    const one = dlg.getByRole('checkbox', { name: /one\/demo/ })
    const broken = dlg.getByRole('checkbox', { name: /broken/ })
    const checked = dlg.getByRole('checkbox', { checked: true })
    await click('全选')
    assert.equal(await checked.count(), 3)
    assert.ok((await broken.isDisabled()) && !(await broken.isChecked()))
    await shot('all-selected')
    await click('取消全选')
    assert.ok(await btn('核对所选').isDisabled())
    for (const query of ['broken', 'no-match']) {
      await filter.fill(query)
      assert.ok(await btn('全选').isDisabled())
    }
    await filter.clear()
    await hit(one)
    await filter.fill('two')
    await click('全选')
    await click('取消全选')
    await filter.clear()
    assert.equal(await checked.count(), 1)
    assert.ok(await one.isChecked())
    await filter.fill('demo')
    await click('全选')
    assert.equal(await checked.count(), 2)
    await dlg.getByText(/已选 2 项/).waitFor()
    await shot('picked')
    await click('核对所选')
    await btn('确认收藏').waitFor()
    await shot('preview')
    await click('返回选择')
    assert.ok(!fs.existsSync(join(f.root, 'open-source-skills')))
    await click('核对所选')
    await click('确认收藏')
    await btn('返回开源收藏').waitFor()
    assert.equal(await btn('继续分类').count(), 0)
    await click('返回开源收藏')
    gh.offline = true
    const requests = gh.requests.length
    await btn(/one\/demo/).waitFor()
    await shot('list')
    await click(/one\/demo/)
    await dlg.getByText(/示例一/).waitFor()
    await click('源码')
    await dlg.getByText(/example.invalid/).waitFor()
    await click('正文')
    await click(/img.bin/)
    await dlg.getByText(/二进制文件/).waitFor()
    await click('LICENSE')
    await dlg.getByText('Example license').waitFor()
    await click(/scripts\/run.sh/)
    await dlg.getByText(/exit 42/).waitFor()
    await shot('source')
    await hit(dlg.locator('summary'))
    await dlg.getByLabel('标签', { exact: true }).fill('评审')
    await dlg.getByLabel('个人备注', { exact: true }).fill('约定流程')
    await click('保存备注')
    await dlg.getByText(/已保存/).waitFor()
    await click('返回列表')
    await dlg.getByLabel('搜索开源收藏').fill('评审 约定')
    await click(/one\/demo/)
    await click('同步到工具')
    await hit(dlg.getByRole('checkbox', { name: /Codex/ }))
    await hit(dlg.getByRole('checkbox', { name: /Claude Code/ }))
    await click('预览同步')
    await btn('确认同步 2 项').waitFor()
    await shot('sync')
    await click('确认同步 2 项')
    await btn('完成').waitFor()
    assert.equal(await btn('继续分类').count(), 0)
    await click('完成')
    assert.ok(!fs.existsSync(f.areas.library))
    const copy = fileList(join(f.areas.codex, 'demo'))
    assert.ok(copy)
    assert.deepEqual(copy, fileList(join(f.home, '.claude/skills/demo')))
    await click('收录到我的 Skills')
    await click('预览收录')
    const saved = fileList(join(f.root, 'open-source-skills'))
    await click('确认收录 1 项')
    await btn('继续分类').waitFor()
    assert.deepEqual(copy, fileList(join(f.areas.library, 'demo')))
    await click('继续分类')
    await btn('移除「skills/demo/SKILL.md」').waitFor()
    await click('取消')
    await btn('继续分类').waitFor()
    assert.deepEqual(copy, fileList(join(f.areas.library, 'demo')))
    await click('继续分类')
    await btn('移除「skills/demo/SKILL.md」').waitFor()
    await dlg.getByLabel('添加场景').fill('评审核对')
    await click('预览分类')
    await shot('classify')
    await click('确认更新 1 项')
    await click('返回收录结果')
    await click('完成')
    assert.deepEqual(f.db.list().notes.find((n) => n.path === 'skills/demo/SKILL.md').info.scenes, [
      '评审核对',
    ])
    assert.deepEqual(fileList(join(f.root, 'open-source-skills')), saved)
    assert.deepEqual(fileList(join(f.areas.codex, 'demo')), copy)
    assert.deepEqual(fileList(join(f.home, '.claude/skills/demo')), copy)
    await click('返回列表')
    await click('完成')
    assert.equal(gh.requests.length, requests)
    assert.deepEqual(errors, [])
    console.log(mobile ? 'touch' : 'desktop', 'collection flow passed')
  } catch (e) {
    console.log((await dlg.innerText().catch(() => '')).slice(0, 600), errors)
    throw e
  } finally {
    await page.close()
    f.cleanup()
  }
}
try {
  await exercise(false)
  await exercise(true)
} finally {
  await browser.close()
}
