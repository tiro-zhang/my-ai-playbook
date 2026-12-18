import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { chromium } from 'playwright'
import { fixture, fileList, write } from './transfer-fixture.mjs'

const shots = fs.mkdtempSync(join(tmpdir(), 'playbook-tools-'))
console.log('screenshots', shots)
const browser = await chromium.launch({ channel: 'chrome', headless: true })
async function exercise(mobile) {
  const { home, areas, full, listen, cleanup, pack } = fixture()
  const url = await listen()
  const ctx = await browser.newContext({
    viewport: { width: mobile ? 390 : 1440, height: mobile ? 844 : 960 },
    isMobile: mobile,
    hasTouch: mobile,
    reducedMotion: 'reduce',
  })
  const p = await ctx.newPage()
  p.setDefaultTimeout(4500)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  const dialog = p.locator('dialog[open]')
  const hit = (loc) => (mobile ? loc.tap() : loc.click())
  const button = (name, parent = p) =>
    parent.getByRole('button', { name, exact: typeof name === 'string' })
  const click = (name, parent) => hit(button(name, parent))
  const select = (name, parent = dialog) => hit(parent.getByRole('checkbox', { name }))
  const shot = async (name) => {
    await p.screenshot({ path: join(shots, (mobile ? 'mobile-' : 'desktop-') + name + '.png') })
    assert.ok(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth + 1))
  }
  const tool = dialog.locator('.tool-row').filter({ hasText: '样例助手' })
  try {
    const custom = join(home, 'demo/skills')
    fs.mkdirSync(custom, { recursive: true })
    areas.claude = join(home, '.claude/skills')
    const source = full('agents', 'demo')
    fs.mkdirSync(areas.claude, { recursive: true })
    fs.symlinkSync(source, join(areas.claude, 'demo'))
    pack('codex', 'second')
    pack('library', 'first')
    await p.goto(url + '/#all')
    await click('管理工具')
    await click('添加工具')
    await dialog.getByLabel('工具名称').fill('样例助手')
    await dialog.getByLabel('Skill 目录').fill('~/demo/skills')
    await dialog.getByLabel('图标').selectOption('★')
    await select(/允许同步/)
    await click('预览设置')
    await click('确认添加')
    await tool.getByText('可读写').waitFor()
    await shot('tools')
    await click('编辑', tool)
    await select(/允许同步/)
    await click('预览设置')
    await click('取消', dialog)
    await click('取消', dialog)
    await tool.getByText('可读写').waitFor()
    await click('完成', dialog)
    await click('扫描本机 Skill')
    await select(/Claude Code/)
    await select(/DeepSeek/)
    await click('重新扫描')
    await click('按工具对照')
    await dialog.getByText('未扫描', { exact: true }).first().waitFor()
    await dialog.getByLabel('按名称查找').fill('demo')
    await dialog.getByLabel('筛选工具').selectOption('claude')
    await dialog.getByLabel('筛选副本状态').selectOption('new')
    await shot('inventory')
    await click(/共享 · 有副本/, dialog)
    await select(/选择此来源/)
    await click('收起详情')
    await click('按来源收录')
    await select(/选择 second/)
    await click('预览收录')
    await click('确认收录 2 项')
    await dialog.getByText('已新增').first().waitFor()
    assert.deepEqual(fileList(join(areas.library, 'demo')), fileList(source))
    await click('完成', dialog)
    await click('同步到工具')
    await dialog.locator('.package-row').first().waitFor()
    assert.ok(await button('预览同步').isDisabled())
    await select(/样例助手/)
    await select(/DeepSeek/)
    await select(/选择 demo/)
    await select(/选择 second/)
    await click('预览同步')
    await button('确认同步 4 项').waitFor()
    await select(/排除此项/, dialog.locator('.skill-destination').first())
    await button('确认同步 3 项').waitFor()
    await click('返回选择')
    await click('预览同步')
    await button('确认同步 4 项').waitFor()
    await shot('multi')
    const dsh = join(home, '.dsh/skills')
    await click('返回选择')
    fs.mkdirSync(dsh, { recursive: true })
    await click('预览同步')
    await button('确认同步 4 项').waitFor()
    fs.mkdirSync(join(custom, 'demo'))
    fs.mkdirSync(join(dsh, 'second'))
    await click('确认同步 4 项')
    await button('重新核对失败项（2）').waitFor()
    await shot('partial')
    const winners = [join(custom, 'second'), join(dsh, 'demo')]
    const ids = winners.map((path) => fs.statSync(path).ino)
    fs.rmdirSync(join(custom, 'demo'))
    fs.rmdirSync(join(dsh, 'second'))
    await click('重新核对失败项（2）')
    await button('确认同步 2 项').waitFor()
    assert.equal(await dialog.locator('.review-item').count(), 2)
    await shot('retry')
    await click('确认同步 2 项')
    await dialog.getByText('已新增').first().waitFor()
    assert.deepEqual(
      ids,
      winners.map((path) => fs.statSync(path).ino),
    )
    for (const dir of [dsh, custom])
      for (const n of ['demo', 'second'])
        assert.deepEqual(fileList(join(dir, n)), fileList(join(areas.library, n)))
    await click('完成', dialog)
    write(join(source, 'changed.txt'), 'local')
    await click('同步到工具')
    await select(/通用用户目录/)
    await select(/选择 demo/)
    await click('预览同步')
    await select(/确认共享影响/)
    await select(/允许覆盖/)
    await button('确认同步 1 项（覆盖 1 项）').waitFor()
    await shot('shared')
    await click('确认同步 1 项（覆盖 1 项）')
    await dialog.getByText('已覆盖').waitFor()
    assert.equal(fs.readlinkSync(join(areas.claude, 'demo')), source)
    assert.deepEqual(fileList(source), fileList(join(areas.library, 'demo')))
    await click('完成', dialog)
    await click('管理工具')
    await click('停用', tool)
    await click('确认停用')
    await tool.getByText('已停用').waitFor()
    if (mobile) await click('完成', dialog)
    else await p.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    await click('同步到工具')
    await dialog.locator('.package-row').first().waitFor()
    assert.equal(await dialog.getByText(/样例助手/).count(), 0)
    await click('取消', dialog)
    assert.deepEqual(errors, [])
    console.log(
      '✓',
      mobile ? '模拟触屏' : '桌面',
      '管理、共享清单、收录、跨目标冲突、精确重试、覆盖、停用',
    )
  } catch (e) {
    console.log((await dialog.textContent().catch(() => ''))?.slice(0, 650), errors)
    throw e
  } finally {
    await ctx.close()
    cleanup()
  }
}
try {
  await exercise(false)
  await exercise(true)
} finally {
  await browser.close()
}
