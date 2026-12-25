// Real HTTP + Chrome against disposable roots, including the optional project source.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { chromium } from 'playwright'
import { fixture, fileList, write } from './transfer-fixture.mjs'

const shots = fs.mkdtempSync(join(tmpdir(), 'asset-review-'))
console.log('screenshots', shots)
const browser = await chromium.launch({ channel: 'chrome', headless: true })
async function exercise(mobile) {
  const { base, root, home, areas, pack, full, db, listen, cleanup } = fixture()
  const url = await listen()
  const ctx = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 960 },
    hasTouch: mobile,
    isMobile: mobile,
    reducedMotion: 'reduce',
  })
  const p = await ctx.newPage()
  p.setDefaultTimeout(4500)
  const errors = []
  const calls = []
  p.on('pageerror', (e) => errors.push(e.message))
  await ctx.route('**/*', (route) => {
    const u = route.request().url()
    if (!u.startsWith(url + '/')) {
      errors.push(u)
      return route.abort()
    }
    calls.push(u.slice(url.length))
    return route.continue()
  })
  const dialog = p.locator('dialog[open]')
  const action = (name, where = p) =>
    where.getByRole('button', { name, exact: typeof name === 'string' })
  const hit = (locator) => (mobile ? locator.tap() : locator.click())
  const click = (name, where = p) => hit(action(name, where))
  const check = (name) => hit(dialog.getByRole('checkbox', { name }))
  const title = (name) => dialog.getByRole('heading', { name, exact: true }).waitFor()
  const snapshot = async (name) => {
    await p.screenshot({
      path: join(shots, (mobile ? 'mobile-' : 'desktop-') + name + '.png'),
      animations: 'disabled',
    })
    assert.deepEqual(
      await p.evaluate(() => {
        const selectors =
          'html,.listing,.asset-tools,dialog[open],.manage-panel,.manage-body,.package-rows,.review-item,.trash-panel,.diff-contents,.manage-footer'
        return Array.from(document.querySelectorAll(selectors))
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((el) => [el.className, el.scrollWidth - el.clientWidth])
      }),
      [],
      name,
    )
  }
  try {
    const local = full('codex', 'review-notes')
    const old = pack('library', 'meeting-actions', '# 整理会议纪要\n\n输出下一步行动。')
    write(join(old, 'local-only.md'), '确认后移除')
    write(join(old, 'assets'), '此文件将被同名目录替换')
    const next = pack('codex', 'meeting-actions', '# 整理会议纪要\n\n按负责人列出下一步行动。')
    write(join(next, 'assets/charts/step-' + '1'.repeat(96) + '.png'), Buffer.from([0, 30, 70]))
    pack('agents', 'weekly-summary', '# 周报摘要')
    pack('project', 'dev-check')
    pack('codex', '.system')
    db.save({ path: 'prompts/one.md', content: '# 提炼访谈要点\n\n提取事实，标明待核对的信息。' })
    db.save({
      path: 'sop/steps.md',
      content: '# 整理学习资料\n\n## 操作步骤\n\n- [ ] 查看原文\n- [ ] 填写标签',
    })
    const original = fileList(local)
    const untouched = fileList(areas.project)
    const initial = fileList(base)
    await p.goto(url + '/#all')
    await action('高级管理').first().waitFor()
    if (mobile) await click('切换侧栏')
    const index = p.locator('.asset-index').last()
    await index.getByRole('heading', { name: '资产分类', exact: true }).waitFor()
    await index.getByRole('heading', { name: '场景', exact: true }).waitFor()
    await action('管理场景', index).waitFor()
    assert.equal(await index.getByRole('heading', { name: '扩展管理', exact: true }).count(), 0)
    assert.equal(await index.getByRole('heading', { name: '资产管理', exact: true }).count(), 0)
    for (const removed of ['插件库', '同步状态', '健康检查'])
      assert.equal(await action(removed, index).count(), 0)
    await click(/^Skills/, index)
    await p.locator('.skill-shortcuts').getByRole('button', { name: '扫描本机 Skill', exact: true }).waitFor()
    await p.locator('.skill-shortcuts').getByRole('button', { name: '开源收藏', exact: true }).waitFor()
    await p.locator('.skill-shortcuts').getByRole('button', { name: '批量同步', exact: true }).waitFor()
    if (mobile) await click('切换侧栏')
    await click(/^全部资产/, p.locator('.asset-index').last())
    await click('高级管理', p.locator('.asset-tools'))
    await title('高级管理')
    for (const label of [
      '导入 Markdown',
      '扫描本机规则',
      '扫描本机 Skill',
      '组合使用',
      '批量选择',
      '模板中心',
      '同步到工具',
      '同步到 Codex',
      '管理工具',
      '同步状态',
      '插件库',
      '扫描插件',
      '开源收藏',
      '查看统计',
      '健康检查',
      '回收站',
    ])
      await action(label, dialog).waitFor()
    await click('关闭', dialog)
    await p
      .locator('[data-path="skills/meeting-actions/SKILL.md"]')
      .getByText('本地 样例', { exact: true })
      .waitFor()
    await p.evaluate(() => window.dispatchEvent(new Event('focus')))
    assert.ok(!calls.some((u) => u.includes('skill-sync')))
    await snapshot('library')
    for (const [entry, heading] of [
      ['同步状态', '同步状态'],
      ['健康检查', '健康检查'],
      ['导入 Markdown', '导入 Markdown'],
      ['组合使用', '组合使用'],
      ['模板中心', '模板中心'],
      ['查看统计', '资产统计'],
      ['管理工具', '管理工具'],
      ['开源收藏', '开源收藏'],
      ['同步到工具', '同步到工具'],
    ]) {
      await click('高级管理', p.locator('.asset-tools'))
      await click(entry, dialog)
      await title(heading)
      assert.equal(await p.locator('dialog[open]').count(), 1)
      await click('关闭', dialog)
      await dialog.waitFor({ state: 'hidden' })
    }
    await click('高级管理', p.locator('.asset-tools'))
    await click('插件库', dialog)
    await p.locator('.plugin-page').getByRole('heading', { name: '插件库', exact: true }).waitFor()
    await p.goBack()
    await action('高级管理', p.locator('.asset-tools')).waitFor()
    await click('高级管理', p.locator('.asset-tools'))
    if (!mobile) {
      await action('扫描本机 Skill').focus()
      await p.keyboard.press('Enter')
    } else await click('扫描本机 Skill')
    await dialog.locator('.package-row').first().waitFor()
    assert.equal(await dialog.locator('.package-row').count(), 3)
    assert.ok(await action('预览收录').isDisabled())
    await snapshot('scan')
    await check(/项目目录/)
    await click('重新扫描')
    await dialog.getByText('dev-check', { exact: true }).waitFor()
    assert.equal(await dialog.locator('.package-row').count(), 4)
    if (mobile) await check(/选择 review-notes/)
    else {
      await dialog.getByRole('checkbox', { name: /选择 review-notes/ }).focus()
      await p.keyboard.press('Space')
    }
    await click(/^存在差异/)
    await check(/选择 meeting-actions/)
    await click('已选 2 项')
    assert.equal(await dialog.locator('.package-row').count(), 2)
    await check(/选择 review-notes/)
    await click('预览收录')
    await title('核对收录内容')
    await dialog.getByText('覆盖后移除').waitFor()
    await dialog.getByText('文件 → 目录').waitFor()
    await dialog.getByText(/将移除 2 项/).waitFor()
    await hit(dialog.locator('summary').filter({ hasText: 'SKILL.md' }))
    await dialog.getByText(/按负责人列出/).waitFor()
    await snapshot('compare')
    await check(/允许覆盖/)
    await action('确认收录 1 项（覆盖 1 项）').waitFor()
    await click('返回选择')
    if (!mobile) await p.keyboard.press('Escape')
    else await click('取消', dialog)
    await dialog.waitFor({ state: 'hidden' })
    assert.deepEqual(fileList(base), initial)
    if (!mobile)
      assert.ok(
        await action('高级管理', p.locator('.asset-tools')).evaluate(
          (el) => el === document.activeElement,
        ),
      )
    await click('高级管理', p.locator('.asset-tools'))
    await click('扫描本机 Skill')
    await check(/选择 review-notes/)
    await check(/选择 meeting-actions/)
    await click('预览收录')
    await title('核对收录内容')
    await check(/允许覆盖/)
    await click('确认收录 2 项（覆盖 1 项）')
    await title('收录结果')
    await dialog.getByText('已覆盖', { exact: true }).waitFor()
    await click('完成', dialog)
    assert.deepEqual(fileList(old), fileList(next))
    const doc = join(root, 'skills/review-notes')
    assert.deepEqual(fileList(doc), original)
    assert.equal(db.list().notes.length, 4)
    await click('高级管理', p.locator('.asset-tools'))
    await click('同步到 Codex')
    await check(/选择 review-notes/)
    await dialog.getByLabel('写入目标').selectOption('agents')
    await action('预览同步').waitFor()
    await click('预览同步')
    await title('核对同步内容')
    await dialog.getByText('~/.agents/skills/review-notes/', { exact: true }).waitFor()
    assert.ok(await action('确认跳过').isDisabled())
    await check(/确认共享影响/)
    await click('确认同步 1 项')
    await title('同步结果')
    await click('完成', dialog)
    assert.deepEqual(fileList(join(areas.agents, 'review-notes')), original)
    await hit(p.locator('[data-path="skills/review-notes/SKILL.md"]'))
    await click('查看完整目录')
    await dialog.getByText('可执行', { exact: true }).first().waitFor()
    await click('关闭', dialog)
    await click('更多操作')
    await click('删除此资产')
    await title('移入回收站')
    await dialog.locator('.file-list summary').click()
    await snapshot('delete')
    await click('确认移入回收站')
    await title('移入回收站结果')
    assert.ok(!fs.existsSync(doc))
    assert.deepEqual(fileList(local), original)
    await click('查看回收站')
    await title('回收站')
    await click('恢复', dialog)
    await title('恢复')
    await click('确认恢复', dialog)
    await title('恢复结果')
    await click('完成', dialog)
    assert.deepEqual(fileList(doc), original)
    await click('批量选择')
    await checkRow('提炼访谈要点')
    if (!mobile) await hit(p.locator('.more-filters'))
    await p.getByLabel('类型筛选').selectOption('SOP')
    await checkRow('整理学习资料')
    await p.getByText('已选 2 项 · 隐藏 1 项', { exact: true }).click()
    await click('取消选择「提炼访谈要点」')
    await click('移入回收站')
    await action('确认移入回收站').waitFor()
    assert.equal(await dialog.locator('.review-item').count(), 1)
    await click('确认移入回收站', dialog)
    await title('移入回收站结果')
    await click('完成', dialog)
    await click('高级管理', p.locator('.asset-tools'))
    await click('回收站')
    await action('彻底删除').waitFor()
    await snapshot('trash')
    await click('彻底删除')
    await dialog.getByText(/工作台将无法恢复此版本/).waitFor()
    await click('返回回收站')
    await click('彻底删除')
    await click('确认彻底删除')
    await title('彻底删除结果')
    await click('查看回收站')
    await dialog.getByText('回收站为空').waitFor()
    assert.ok(fs.existsSync(join(root, 'prompts/one.md')))
    assert.ok(!fs.existsSync(join(root, 'sop/steps.md')))
    assert.deepEqual(fileList(areas.project), untouched)
    assert.ok(!fs.existsSync(join(base, 'executed')))
    assert.ok(fs.existsSync(home))
    assert.deepEqual(errors, [])
    console.log(
      '✓',
      mobile ? '模拟触屏' : '桌面与键盘',
      '扫描、筛选、差异、收录、导出、单删恢复、批量选择与彻底删除',
    )
    async function checkRow(title) {
      await hit(p.getByRole('checkbox', { name: '选择「' + title + '」' }))
    }
  } catch (error) {
    await p.screenshot({ path: join(shots, 'error.png') })
    console.log('errors', errors)
    throw error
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
