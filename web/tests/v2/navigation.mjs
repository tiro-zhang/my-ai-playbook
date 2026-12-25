import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { write, fileList } from '../transfer-fixture.mjs'
import { skill, guide, seed } from './sample.mjs'

export async function menus(f) {
  const {
    p,
    open,
    click,
    field,
    button,
    dialog,
    shot,
    heading,
    mobile,
    refresh,
    hit,
    entry,
    root,
  } = f
  const bar = p.locator('.asset-tools'),
    popup = p.locator('.menu-options')
  await open('all')
  await heading('这里还没有内容')
  await shot('empty')
  const untouched = fileList(root)
  async function leave(group) {
    const close = button('关闭', dialog)
    await close.and(p.locator(':enabled')).waitFor()
    if (mobile) await hit(close)
    else await p.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    if (!mobile && group) await button(group, bar).and(p.locator(':focus')).waitFor()
  }
  await click('新建资产')
  await heading('新建资产', dialog)
  await leave()
  for (const [group, item] of [
    ['导入', '导入 Markdown'],
    ['导入', '扫描本机规则'],
    ['导入', '扫描本机 Skill'],
  ]) {
    await click(group, bar)
    assert.equal(await button(group, bar).getAttribute('aria-expanded'), 'true')
    await shot('menu-' + group)
    await click(item, popup)
    await dialog.locator('h2').waitFor()
    await shot('opened-' + item)
    await leave(group)
  }
  for (const item of ['模板中心', '查看统计', '回收站', '管理工具', '开源收藏']) {
    await click('高级管理', bar)
    await click(item, dialog)
    await dialog.locator('h2').waitFor()
    await shot('opened-' + item)
    await leave('高级管理')
  }
  if (!mobile) {
    await click('导入', bar)
    await p.keyboard.press('ArrowDown')
    assert.ok(await button('扫描本机规则', popup).evaluate((el) => el === document.activeElement))
    await p.keyboard.press('Escape')
    assert.ok(await button('导入', bar).evaluate((el) => el === document.activeElement))
  }
  assert.deepEqual(fileList(root), untouched)
  seed(f)
  await refresh()
  await entry(skill).waitFor()
  await click('组合使用', bar)
  await dialog.locator('h2').waitFor()
  await leave('组合使用')
  const category = async (name) => {
    if (mobile) await click('切换侧栏')
    await click(name, p.locator('.asset-index'))
  }
  await category(/^Agent 规则/)
  assert.equal(await p.locator('.skill-shortcuts').count(), 0)
  await category(/^Skills/)
  const quick = p.locator('.skill-shortcuts')
  await shot('skills')
  for (const name of ['扫描本机 Skill', '开源收藏', '批量同步'])
    assert.ok(await button(name, quick).isVisible())
  for (const name of ['同步到工具', '同步到 Codex']) {
    await click('批量同步', quick)
    await click(name, popup)
    await heading(name, dialog)
    await dialog.locator('.package-row').first().waitFor()
    assert.equal(await dialog.locator('.package-row input:checked').count(), 0)
    assert.ok(await button('预览同步', dialog).isDisabled())
    await leave()
  }
  await click('高级管理', bar)
  await click('同步到工具', dialog)
  await heading('同步到工具', dialog)
  await leave('高级管理')
  await field('当前列表内搜索').fill('没有这篇')
  await heading('没有符合条件的条目')
  await click('类型 · Skills')
  await heading('没有符合条件的条目')
  assert.equal(await field('当前列表内搜索').inputValue(), '没有这篇')
  await click('重置全部条件')
  assert.equal(await p.locator('.asset-row').count(), 2)
}

export async function directAndLateRead(f) {
  const { p, open, entry, hit, click, button, paper, heading, field, shot } = f
  seed(f)
  f.pack('library', 'another', '# 分镜脚本')
  await open('skills')
  const index = p.locator('.asset-index')
  const filters = field('类型筛选')
  assert.equal(await p.locator('.asset-row').count(), 2)
  assert.equal(await button(/^Skills/, index).getAttribute('aria-pressed'), 'true')
  await button('类型 · Skills').waitFor()
  if (!f.mobile) await hit(p.locator('.more-filters'))
  await filters.selectOption('Agent 规则')
  assert.equal(await p.locator('.asset-row').count(), 3)
  await click('类型 · Agent 规则')
  await field('当前列表内搜索').fill('分镜')
  await click('未设场景', index)
  const second = p.locator('.asset-row .entry').nth(1)
  const selected = await second.getAttribute('data-path')
  await hit(second)
  await paper.waitFor()
  await p.goBack()
  await entry(selected).and(p.locator(':focus')).waitFor()
  assert.equal(await field('当前列表内搜索').inputValue(), '分镜')
  await hit(entry(skill))
  await heading('分镜助手', paper)
  await button('同步此 Skill').and(p.locator(':enabled')).waitFor()
  let release
  const gate = new Promise((resolve) => {
    release = resolve
  })
  await p.route('**/api/assets/skill-file', async (route) => {
    await gate
    await route.continue()
  })
  await click('阅读完整指南', paper)
  await paper.getByText(/正在读取/).waitFor()
  await field('当前列表内搜索').fill('分镜助手')
  release()
  await heading('guide.md', paper)
  assert.equal(await field('当前列表内搜索').inputValue(), '分镜助手')
  assert.ok(await field('当前列表内搜索').evaluate((el) => el === document.activeElement))
  await shot('late-filter')
  await click('返回列表', p.locator('.readbar'))
  await entry(skill).and(p.locator(':focus')).waitFor()
  assert.equal(await p.locator('.asset-row').count(), 1)
}

export async function legacyEntry(f) {
  const {
    root,
    p,
    open,
    mobile,
    click,
    entry,
    hit,
    heading,
    reader,
    paper,
    dialog,
    field,
    button,
    shot,
  } = f
  const dir = seed(f)
  const legacy = 'skills/old-notes/SKILL.md'
  const source = '---\nname: old-notes\n---\n# 旧笔记\n\n只保留这段内容。'
  write(join(root, legacy), source)
  await open('all')
  const category = async (name) => {
    if (mobile) await click('切换侧栏')
    await click(name, p.locator('.asset-index'))
    if (mobile) await dialog.waitFor({ state: 'hidden' })
  }
  await category('未设场景')
  await category(/^Skills/)
  assert.equal(await p.locator('.asset-row').count(), 2)
  await hit(entry(legacy))
  await heading('旧笔记', paper)
  await paper.getByText('只保留这段内容。').waitFor()
  await paper.getByText(/1 个文件/).waitFor()
  assert.equal(await paper.locator('.package-panel p').count(), 0)
  await click('编辑', reader)
  assert.equal(await field('正文', dialog).inputValue(), source)
  await field('正文', dialog).fill(source + '\n\n补充')
  await click('关闭', dialog)
  await dialog.getByText(/尚未正式保存/).waitFor()
  await click('保留草稿退出', dialog)
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(fs.readFileSync(join(root, legacy), 'utf8'), source)
  await click('返回列表', reader)
  await reader.waitFor({ state: 'hidden' })
  await hit(entry(skill))
  await heading('分镜助手', paper)
  await button('同步此 Skill', reader).and(p.locator(':enabled')).waitFor()
  await click('阅读完整指南', paper)
  await heading('guide.md', paper)
  await click('打开分镜模板', paper)
  await heading('plan.md', paper)
  await shot('anchored')
  await click('返回上一级', reader)
  await heading('guide.md', paper)
  await click('返回上一级', reader)
  await heading('分镜助手', paper)
  fs.symlinkSync(join(dir, guide), join(dir, 'shortcut.md'))
  await f.refresh()
  await paper.getByRole('alert').first().waitFor()
  assert.ok(await button('同步此 Skill', reader).isDisabled())
  await paper.getByText('阅读完整指南').waitFor()
  fs.unlinkSync(join(dir, 'shortcut.md'))
  await click('重新核对', paper)
  await button('同步此 Skill', reader).and(p.locator(':enabled')).waitFor()
  await click('返回列表', reader)
  assert.equal(await p.locator('.asset-row').count(), 2)
  assert.ok(await button('未设场景', p.locator('.criteria')).isVisible())
}

export async function preserveReadingOffset(f) {
  const { p, open, hit, click, entry, reader, paper, button, field } = f
  seed(f)
  await open('all')
  await click('卡片视图')
  await hit(entry(skill))
  const sync = button('同步此 Skill', reader)
  await sync.and(p.locator(':enabled')).waitFor()
  const marker = () =>
    paper.evaluate((el) => {
      const text = el.querySelectorAll('.markdown p')[5]
      return [
        el.scrollTop,
        text.textContent,
        text.getBoundingClientRect().top - el.getBoundingClientRect().top,
      ]
    })
  await paper.evaluate((el) => {
    el.scrollTop = 475
  })
  const original = await marker()
  assert.equal(original[0], 475)
  await p.keyboard.press('Control+k')
  await field('搜索全部内容').fill('分镜规则')
  // Ensure scroll restoration has run before the file count is available.
  let release
  const gate = new Promise((resolve) => {
    release = resolve
  })
  await p.route('**/api/assets/files', async (route) => {
    await gate
    await route.continue()
  })
  try {
    await click('退出全库搜索')
    await reader.getByText('正在核对目录…').waitFor()
    await p.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
  } finally {
    release()
  }
  await sync.and(p.locator(':enabled')).waitFor()
  await p.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  )
  assert.deepEqual(await marker(), original)
  await click('返回列表', reader)
  await p.locator('.asset-card').first().waitFor()
}

export async function searchKeyboardFocus(f) {
  const { p, open, field, button, hit, entry, paper } = f
  seed(f)
  await open('all')
  await hit(entry(skill))
  await paper.waitFor()
  // Move focus as soon as the search controls appear, before the next frame.
  await p.evaluate(() => {
    const observer = new MutationObserver(() => {
      const exit = document.querySelector('button[aria-label="退出全库搜索"]')
      if (!exit) return
      observer.disconnect()
      exit.focus()
    })
    observer.observe(document.body, { childList: true, subtree: true, attributes: true })
  })
  await p.keyboard.press('Control+k')
  const exit = button('退出全库搜索')
  await exit.waitFor()
  await p.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  )
  assert.equal(
    await p.evaluate(() => document.activeElement.getAttribute('aria-label')),
    '退出全库搜索',
  )
  await p.keyboard.press('Enter')
  await paper.waitFor()
  await p.keyboard.press('Control+k')
  const search = field('搜索全部内容')
  await search.and(p.locator(':focus')).waitFor()
  await p.keyboard.insertText('分镜')
  await p.keyboard.press('Tab')
  await p.keyboard.press('Control+k')
  await search.and(p.locator(':focus')).waitFor()
  assert.deepEqual(
    await search.evaluate((input) => [input.selectionStart, input.selectionEnd]),
    [0, 2],
  )
  await p.keyboard.press('Escape')
  await paper.waitFor()
}

export async function restoredFileFocus(f) {
  const { p, open, button, hit, click, entry, paper, reader, heading } = f
  seed(f)
  await open('all')
  await hit(entry(skill))
  await button('同步此 Skill', reader).and(p.locator(':enabled')).waitFor()
  await click('阅读完整指南', paper)
  await click('打开分镜模板', paper)
  await heading('plan.md', paper)
  let release
  const gate = new Promise((resolve) => {
    release = resolve
  })
  await p.route('**/api/assets/skill-file', async (route) => {
    if (route.request().postDataJSON().file === guide) await gate
    await route.continue()
  })
  const back = button('返回上一级', reader)
  try {
    await hit(back)
    await heading('guide.md', paper)
    await paper.getByText(/正在读取/).waitFor()
    await back.focus()
  } finally {
    release()
  }
  await button('打开分镜模板', paper).waitFor()
  assert.equal(
    await p.evaluate(() => document.activeElement.getAttribute('aria-label')),
    '返回上一级',
  )
  await p.keyboard.press('Enter')
  await heading('分镜助手', paper)
  assert.ok(await paper.evaluate((el) => el === document.activeElement))
}
