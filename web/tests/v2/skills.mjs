import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { write, fileList } from '../transfer-fixture.mjs'
import { setFields, inspect } from '../../shared/markdown.mjs'
import { skill, rule, guide, template, planText, seed } from './sample.mjs'

export async function journey(f) {
  const {
    p,
    open,
    entry,
    click,
    button,
    hit,
    field,
    dialog,
    reader,
    paper,
    shot,
    heading,
    refresh,
    calls,
    home,
    root,
  } = f
  await open('all')
  await heading('这里还没有内容')
  const before = fileList(home)
  seed(f)
  await refresh()
  await entry(skill).waitFor()
  assert.equal(await p.locator('.asset-row').count(), 2)
  assert.equal(await p.locator('.reading').count(), 0)
  assert.ok(!calls.some((c) => c.includes('skill-sync') || c.includes('assets/files')))
  assert.deepEqual(
    await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('visits-'))),
    [],
  )
  await shot('library')
  await click('批量选择')
  await hit(field('选择「分镜助手」'))
  await hit(field('选择「分镜规则」'))
  await click('设置分类')
  await field('添加场景', dialog).fill('短片制作')
  await field('添加标签', dialog).fill('审核')
  await click('预览分类', dialog)
  await heading('核对分类', dialog)
  await button('确认更新 2 项', dialog).waitFor()
  await shot('review')
  await click('确认更新 2 项', dialog)
  await heading('分类结果', dialog)
  assert.equal(await dialog.getByText('已更新', { exact: true }).count(), 2)
  await click('完成', dialog)
  await click('退出选择')
  const entryText = fs.readFileSync(join(root, skill), 'utf8')
  assert.deepEqual(inspect(skill, entryText).scenes, ['短片制作'])
  await click('工作台', p.locator('nav'))
  const hero = p.locator('.hero')
  const scene = button('短片制作', hero)
  await scene.waitFor()
  assert.equal(await scene.locator('small').innerText(), '2')
  await hit(scene)
  assert.equal(await p.locator('.result-set .entry').count(), 2)
  await shot('home')
  await field('类型筛选').selectOption('Skills')
  assert.equal(await p.locator('.result-set .entry').count(), 1)
  await click('复制入口源码「分镜助手」', p.locator('.result-set'))
  assert.equal(await p.evaluate(() => window.writes.at(-1)), entryText)
  await hit(entry(skill))
  await heading('分镜助手', paper)
  await button('查看完整目录', reader).waitFor()
  await click('复制入口源码', reader)
  assert.equal(await p.evaluate(() => window.writes.at(-1)), entryText)
  await shot('entry')
  assert.ok(!calls.some((c) => c.includes('skill-sync')))
  const position = () => paper.evaluate((el) => el.scrollTop)
  const center = async (name) => {
    const el = button(name, paper)
    await el.evaluate((node) => node.scrollIntoView({ block: 'center' }))
    return position()
  }
  const original = await center('阅读完整指南')
  assert.ok(original > 100)
  await click('阅读完整指南', paper)
  await heading('guide.md', paper)
  const guideTop = await center('打开分镜模板')
  assert.ok(guideTop > 100)
  await click('无效标题', paper)
  await p.getByText(/标题不可用/).waitFor()
  assert.ok(
    Math.abs((await position()) - guideTop) < 3,
    JSON.stringify([
      guideTop,
      await position(),
      await p.evaluate(() => history.state.playbook.trail),
    ]),
  )
  await click('打开分镜模板', paper)
  await heading('plan.md', paper)
  const target = paper.getByRole('heading', { name: '检查', exact: true })
  await target.waitFor()
  assert.ok(
    await target.evaluate(
      (el) =>
        Math.abs(
          el.getBoundingClientRect().top - el.closest('.paper').getBoundingClientRect().top,
        ) < 40,
    ),
  )
  assert.ok(await paper.locator('.scrollTable').evaluate((el) => el.scrollWidth > el.clientWidth))
  assert.ok(await paper.locator('.markdown pre').evaluate((el) => el.scrollWidth > el.clientWidth))
  await shot('template')
  assert.ok(!(await p.evaluate(() => window.executed)))
  await click('复制当前文件', reader)
  assert.equal(await p.evaluate(() => window.writes.at(-1)), planText)
  await p.evaluate(() => (window.rejectCopy = true))
  await click('复制当前文件', reader)
  await heading('请手动复制', dialog)
  assert.equal(await field('手动复制', dialog).inputValue(), planText)
  await click('关闭', dialog)
  await p.evaluate(() => (window.rejectCopy = false))
  async function cancelSync(name) {
    const trigger = button('同步此 Skill', reader)
    const top = await position()
    assert.ok(await trigger.evaluate((el) => el.getBoundingClientRect().bottom < innerHeight))
    assert.equal(
      await reader.locator('.package-file b').innerText(),
      name === 'plan.md' ? name : 'SKILL.md',
    )
    await hit(trigger)
    await heading('同步此 Skill', dialog)
    const choice = dialog.getByRole('checkbox', { name: /Codex/ })
    await choice.waitFor()
    assert.ok(await button('预览同步', dialog).isDisabled())
    assert.equal(await dialog.locator('.package-row').count(), 0)
    await hit(choice)
    await click('预览同步', dialog)
    await heading('核对同步内容', dialog)
    assert.equal(await dialog.locator('.skill-destination').count(), 1)
    assert.match(await dialog.innerText(), /shot-plan/)
    assert.match(await dialog.innerText(), /6 个文件/)
    await shot('sync-' + name)
    await click('关闭', dialog)
    await dialog.waitFor({ state: 'hidden' })
    if (!f.mobile) await trigger.and(p.locator(':focus')).waitFor()
    await heading(name, paper)
    assert.ok(Math.abs((await position()) - top) < 3)
    assert.deepEqual(fileList(home), before)
  }
  await cancelSync('plan.md')
  await click('后退', reader)
  await heading('guide.md', paper)
  await paper.locator('.markdown').waitFor()
  assert.ok(
    Math.abs((await position()) - guideTop) < 3,
    JSON.stringify([
      guideTop,
      await position(),
      await p.evaluate(() => history.state.playbook.trail),
    ]),
  )
  await click('前进', reader)
  await heading('plan.md', paper)
  await paper.locator('.markdown').waitFor()
  await click('返回上一级', reader)
  await heading('guide.md', paper)
  await paper.locator('.markdown').waitFor()
  await click('返回上一级', reader)
  await heading('分镜助手', paper)
  assert.ok(Math.abs((await position()) - original) < 3)
  await cancelSync('分镜助手')
  if (!f.mobile) {
    const link = button('无效文件', paper)
    await link.focus()
    await refresh()
    await link.and(p.locator(':focus')).waitFor()
  }
  await click('无效文件', paper)
  await p.getByText(/目标已移走或不可用/).waitFor()
  await click('查看规则', paper)
  await heading('分镜规则', paper)
  await click('后退', reader)
  await heading('分镜助手', paper)
  await click('查看完整目录', reader)
  await click(template, dialog)
  await heading('plan.md', paper)
  await click('源码', paper)
  assert.equal(await paper.locator('.raw').textContent(), planText)
  await click('正文', paper)
  await click('返回列表', reader)
  await scene.waitFor()
  assert.equal(await scene.getAttribute('aria-pressed'), 'true')
  assert.equal(await p.locator('.result-set .entry').count(), 1)
  await entry(skill).and(p.locator(':focus')).waitFor()
  assert.ok(await entry(skill).evaluate((el) => el === document.activeElement))
  const visited = await p.evaluate(() =>
    JSON.parse(
      localStorage.getItem(Object.keys(localStorage).find((key) => key.startsWith('visits-'))),
    ),
  )
  assert.ok(visited.every((v) => v.path === skill || v.path === rule))
  assert.equal(visited.filter((v) => v.path === skill).length, 1)
}

export async function historyAndFiles(f) {
  const {
    root,
    p,
    open,
    hit,
    entry,
    button,
    click,
    reader,
    paper,
    dialog,
    heading,
    shot,
    field,
    refresh,
    calls,
  } = f
  const dir = seed(f)
  write(join(dir, 'assets/large.txt'), Buffer.alloc(8 * 1024 * 1024 + 1, 65))
  const large = Buffer.alloc(1024 * 1024 + 1, 65)
  write(join(dir, 'assets/source.md'), large)
  const start = Date.now()
  await open('all')
  await p.locator('.asset-index').waitFor()
  assert.equal(await p.locator('.asset-index > button').count(), 9)
  const extensions = p.getByRole('group', { name: '扩展管理' })
  assert.equal(await extensions.getByRole('button', { name: '插件库' }).count(), 1)
  await field('当前列表内搜索').fill('分镜')
  await click('未设场景', p.locator('.asset-index'))
  await click(/^Skills/, p.locator('.asset-index'))
  assert.equal(await p.locator('.asset-row').count(), 1)
  assert.equal(await field('当前列表内搜索').inputValue(), '分镜')
  await hit(entry(skill))
  await heading('分镜助手', paper)
  await button('同步此 Skill', reader).and(p.locator(':enabled')).waitFor()
  console.log('9 MiB fixture, initial page to manifest', Date.now() - start, 'ms')
  assert.equal(calls.filter((s) => s.includes('skill-file')).length, 0)
  await shot('three-columns')
  await click('加入收藏', reader)
  await button('取消收藏', reader).waitFor()
  assert.deepEqual(f.db.list().favorites, [skill])
  const centered = async (name) => {
    await button(name, paper).evaluate((el) => el.scrollIntoView({ block: 'center' }))
    return paper.evaluate((el) => el.scrollTop)
  }
  const position = async (top) => {
    await paper.locator('.markdown').waitFor()
    const actual = await paper.evaluate((el) => el.scrollTop)
    assert.ok(Math.abs(top - actual) < 3, JSON.stringify({ top, actual }))
  }
  const original = await centered('阅读完整指南')
  const address = p.url()
  await click('阅读完整指南', paper)
  await heading('guide.md', paper)
  const middle = await centered('打开分镜模板')
  await click('打开分镜模板', paper)
  await heading('plan.md', paper)
  assert.equal(p.url(), address)
  assert.ok(!(await p.evaluate(() => JSON.stringify(history.state).includes('镜头语言'))))
  await p.goBack()
  await heading('guide.md', paper)
  await position(middle)
  await p.goBack()
  await heading('分镜助手', paper)
  await position(original)
  await p.goForward()
  await heading('guide.md', paper)
  await position(middle)
  await p.goForward()
  await heading('plan.md', paper)
  await paper.locator('.markdown').waitFor()
  const at = await paper.evaluate((el) => el.scrollTop)
  assert.ok(at > 100)
  await p.keyboard.press('Control+k')
  await field('搜索全部内容').fill('规则')
  await click('退出全库搜索')
  await heading('plan.md', paper)
  await position(at)
  for (const width of [1021, 1020, 721, 720, 375, 1440]) {
    await p.setViewportSize({ width, height: 840 })
    await p.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
    assert.equal(await p.locator('.asset-index').isVisible(), width >= 1021)
    assert.equal(await p.locator('.listing').isVisible(), width > 720)
    await shot('width-' + width)
  }
  await click('查看完整目录', reader)
  await click('assets/示例.bin', dialog)
  await paper.getByText(/二进制或非 UTF/).waitFor()
  assert.equal(await button('复制当前文件', reader).count(), 0)
  await click('查看完整目录', reader)
  await click('assets/large.txt', dialog)
  await paper.getByText(/文件超过 8 MiB/).waitFor()
  await click('查看完整目录', reader)
  const read = Date.now()
  await click('assets/source.md', dialog)
  await paper.locator('.raw').waitFor()
  assert.equal(await paper.locator('.raw').evaluate((el) => el.textContent.length), large.length)
  console.log('1 MiB + 1 byte Markdown to visible source', Date.now() - read, 'ms')
  await shot('long')
  let release
  const gate = new Promise((resolve) => {
    release = resolve
  })
  await p.route('**/api/assets/skill-file', async (route) => {
    if (route.request().postDataJSON().file === guide) await gate
    await route.continue()
  })
  await click('查看完整目录', reader)
  await click(guide, dialog)
  await dialog.getByText(/正在读取 references/).waitFor()
  await click('scripts/local.sh', dialog)
  await heading('local.sh', paper)
  const done = p.waitForResponse(
    (r) => r.url().includes('skill-file') && r.request().postDataJSON().file === guide,
  )
  release()
  await done
  await p.unroute('**/api/assets/skill-file')
  await p.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  )
  assert.match(await paper.locator('.raw').innerText(), /touch/)
  assert.equal(await button('编辑', reader).count(), 0)
  assert.equal(await button('正文', paper).count(), 0)
  write(join(dir, guide), '新版外部指南')
  await refresh()
  await paper.getByText(/版本已变化/).waitFor()
  assert.equal(await paper.locator('.raw').count(), 0)
  assert.ok(await button('同步此 Skill', reader).isDisabled())
  await click('重新核对', paper)
  await heading('分镜助手', paper)
  await click('阅读完整指南', paper)
  await paper.getByText('新版外部指南').waitFor()
  await click('返回列表', reader)
  await click('卡片视图')
  await click(/^全部资产/, p.locator('.asset-index'))
  assert.equal(await p.locator('.asset-card').count(), 2)
  assert.equal(await field('当前列表内搜索').inputValue(), '分镜')
  assert.equal(
    await button('未设场景', p.locator('.asset-index')).getAttribute('aria-pressed'),
    'true',
  )
  await hit(entry(rule))
  write(join(root, rule), setFields('# 分镜规则', { scenes: ['其他'] }))
  await refresh()
  await paper.getByText(/不在当前结果/).waitFor()
  fs.renameSync(join(root, rule), join(root, 'moved.md'))
  await refresh()
  await paper.getByText(/文件已移走/).waitFor()
  await click('返回列表', reader.locator('.readbar'))
  assert.equal(await p.locator('.asset-card').count(), 1)
  assert.equal(await field('当前列表内搜索').inputValue(), '分镜')
}

export async function toolCopies(f) {
  const {
    home,
    areas,
    p,
    paper,
    reader,
    open,
    hit,
    entry,
    dialog,
    button,
    field,
    click,
    shot,
    calls,
    heading,
    refresh,
  } = f
  const dir = seed(f)
  const codex = join(areas.codex, 'shot-plan')
  const claude = join(home, '.claude/skills/shot-plan')
  const cursor = join(home, '.cursor/skills/shot-plan')
  const dsh = join(home, '.dsh/skills/shot-plan')
  fs.cpSync(dir, codex, { recursive: true })
  fs.cpSync(dir, claude, { recursive: true })
  fs.chmodSync(join(claude, 'scripts/local.sh'), 0o644)
  fs.mkdirSync(areas.project, { recursive: true })
  write(join(cursor, 'SKILL.md'), 'broken')
  await open('all')
  await hit(entry(skill))
  await click('核对工具副本', paper)
  const choices = paper.locator('.tool-choices')
  const select = (name) => hit(field('核对 ' + name, choices))
  const check = async () => {
    await click('开始检查', choices)
    await choices.getByText(/检查于/).waitFor()
  }
  const state = async (name, text) => {
    const row = choices
      .locator('label')
      .filter({ has: p.locator('span').filter({ hasText: name }) })
    assert.match(await row.locator('small').innerText(), text)
  }
  await select('Codex 用户目录')
  await select('Claude Code')
  assert.ok(!calls.some((url) => url.includes('skill-sync/scan')))
  await check()
  await state('Codex', /^一致$/)
  await state('Claude Code', /^有差异$/)
  await state('Cursor', /^未检查$/)
  await shot('checked')
  for (const name of ['Cursor', 'DeepSeek Harness', '项目目录']) await select(name)
  await state('Codex', /^未检查$/)
  await paper.getByText(/范围已变化，请重新检查/).waitFor()
  await check()
  await state('Cursor', /^检查失败/)
  await state('DeepSeek', /^目录不存在$/)
  await state('项目目录', /^未找到$/)
  write(join(dir, 'refresh.md'), 'check again')
  await refresh()
  await paper.getByText(/个人包已更新，请重新检查/).waitFor()
  await state('Codex', /^未检查$/)
  write(join(codex, 'local.txt'), 'stay until authorized')
  write(join(claude, 'private.txt'), 'do not replace')
  const original = fileList(claude)
  await check()
  const sync = async (...targets) => {
    await click('同步此 Skill', reader)
    await heading('同步此 Skill', dialog)
    for (const name of targets) await hit(dialog.getByRole('checkbox', { name }))
    await click('预览同步', dialog)
    await heading('核对同步内容', dialog)
  }
  const rows = dialog.locator('.skill-destination')
  const allow = async (pattern, where = dialog) => {
    const updated = p.waitForResponse((r) => r.url().endsWith('/api/skill-sync/preview'))
    await hit(where.getByRole('checkbox', { name: pattern }))
    await updated
    await dialog.locator('.manage-footer .primary:enabled').waitFor()
  }
  await sync(/Codex/, /Claude Code/)
  assert.equal(await rows.count(), 2)
  await button('确认跳过', dialog).waitFor()
  assert.match(await rows.first().innerText(), /local.txt/)
  assert.match(await rows.last().innerText(), /private.txt/)
  await allow(/允许覆盖/, rows.first())
  await click('确认同步 1 项（覆盖 1 项）', dialog)
  await heading('同步结果', dialog)
  await dialog.getByText('已覆盖').waitFor()
  await dialog.getByText('已跳过').waitFor()
  assert.equal(await button('继续分类', dialog).count(), 0)
  assert.deepEqual(fileList(codex), fileList(dir))
  assert.deepEqual(fileList(claude), original)
  await click('完成', dialog)
  await paper.getByText(/同步结果已更新，请重新检查/).waitFor()
  await state('Codex', /^未检查$/)
  fs.mkdirSync(areas.agents, { recursive: true })
  const shared = join(areas.agents, 'shot-plan')
  fs.symlinkSync(codex, shared)
  write(join(codex, 'shared.txt'), 'shared')
  await select('通用用户目录')
  await check()
  await state('Codex', /共享位置.*通用用户目录/)
  await state('通用用户目录', /共享位置.*Codex/)
  await sync(/Codex/)
  await allow(/允许覆盖/)
  await button('确认跳过', dialog).waitFor()
  await allow(/确认共享影响/)
  await shot('shared')
  await click('确认同步 1 项（覆盖 1 项）', dialog)
  await dialog.getByText('已覆盖').waitFor()
  await click('完成', dialog)
  assert.deepEqual(fileList(codex), fileList(dir))
  assert.equal(fs.readlinkSync(shared), codex)
  fs.unlinkSync(join(cursor, 'SKILL.md'))
  fs.rmdirSync(cursor)
  await sync(/DeepSeek/, /Cursor/)
  await button('确认同步 2 项', dialog).waitFor()
  fs.mkdirSync(cursor)
  await click('确认同步 2 项', dialog)
  await button('重新核对失败项（1）', dialog).waitFor()
  assert.deepEqual(fileList(dsh), fileList(dir))
  const inode = fs.statSync(dsh).ino
  fs.rmdirSync(cursor)
  await click('重新核对失败项（1）', dialog)
  await button('确认同步 1 项', dialog).waitFor()
  assert.equal(await rows.count(), 1)
  assert.match(await rows.innerText(), /Cursor/)
  await click('返回选择', dialog)
  await heading('同步此 Skill', dialog)
  assert.equal(await dialog.getByRole('checkbox', { name: /DeepSeek/ }).isChecked(), false)
  assert.equal(await dialog.getByRole('checkbox', { name: /Cursor/ }).isChecked(), true)
  await click('预览同步', dialog)
  await button('确认同步 1 项', dialog).waitFor()
  assert.equal(await rows.count(), 1)
  assert.match(await rows.innerText(), /Cursor/)
  await click('确认同步 1 项', dialog)
  await dialog.getByText('已新增').waitFor()
  await click('完成', dialog)
  assert.deepEqual(fileList(cursor), fileList(dir))
  assert.equal(fs.statSync(dsh).ino, inode)
}
