import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { fixture, write, fileList, apply, post } from '../transfer-fixture.mjs'
import { assetTrash } from '../../server/trash.mjs'
import { setFields } from '../../shared/markdown.mjs'
import { skill, rule, seed } from './sample.mjs'

export async function scenesAndSorting(f) {
  const {
    p,
    open,
    button,
    click,
    dialog,
    hit,
    heading,
    field,
    entry,
    reader,
    shot,
    root,
    db,
    refresh,
  } = f
  const rail = p.locator('.hero .scene-rail')
  const query = field('搜索全部内容')
  const counter = (name) => button(name, rail).locator('small').innerText()
  const key = 'playbook-scenes-' + db.list().libraryId
  const reopen = async () => {
    await p.reload()
    await p.locator('.lamp.connected').waitFor()
    await rail.waitFor()
  }
  await open('home')
  assert.equal(await counter('全部场景'), '0')
  assert.equal(await counter('未设场景'), '0')
  seed(f)
  const inbox = 'inbox/灵感.md'
  write(join(root, inbox), '# 分镜灵感')
  await refresh()
  await rail.getByText('2').first().waitFor()
  assert.equal(await counter('全部场景'), '2')
  assert.equal(await counter('未设场景'), '2')
  assert.equal(await rail.locator('button').count(), 3)
  await query.fill('分镜')
  await click('未设场景', rail)
  const rows = p.locator('.result-set .entry')
  assert.equal(await rows.count(), 2)
  await click('全部场景', rail)
  assert.equal(await query.inputValue(), '分镜')
  assert.equal(await rows.count(), 3)
  await query.fill('')
  const before = fileList(root)
  await click('管理场景', rail)
  const name = field('场景名称', dialog)
  await name.fill('    ')
  assert.ok(await button('添加场景', dialog).isDisabled())
  for (const text of ['  Video  ', 'video', '短片制作', '留待使用']) {
    await name.fill(text)
    await click('添加场景', dialog)
    if (text === 'video') await dialog.getByText('已有同名场景').waitFor()
  }
  await click('移除「Video」', dialog)
  await dialog.getByText('已移除「Video」').waitFor()
  await click('完成', dialog)
  assert.equal(await button('短片制作', rail).count(), 0)
  assert.deepEqual(fileList(root), before)
  await click('新建资产')
  await hit(dialog.locator('.tile').filter({ hasText: 'SOP' }))
  await button('短片制作', dialog.getByRole('group', { name: '常用场景' })).waitFor()
  await click('关闭', dialog)
  await query.fill('分镜规则')
  await hit(entry(rule))
  await click('编辑', reader)
  await dialog.locator('#options-场景 option[value="短片制作"]').waitFor({ state: 'attached' })
  await click('关闭', dialog)
  await click('返回列表', reader)
  await query.fill('')
  for (const [path, scenes] of [
    [rule, ['短片制作']],
    [skill, ['短片制作', '成本分析']],
  ]) {
    const file = join(root, path)
    write(file, setFields(fs.readFileSync(file, 'utf8'), { scenes }))
  }
  await refresh()
  await button('短片制作', rail).waitFor()
  assert.equal(await counter('短片制作'), '2')
  assert.equal(await counter('成本分析'), '1')
  await click('成本分析', rail)
  await click('短片制作', rail)
  assert.equal(await rows.count(), 2)
  await field('类型筛选').selectOption('Skills')
  assert.equal(await rows.count(), 1)
  await click('短片制作', rail)
  const trash = assetTrash(root, db)
  apply(trash, { action: 'trash', paths: [skill] })
  await refresh()
  await heading('没有符合条件的条目')
  assert.equal(await button('成本分析', rail).count(), 0)
  await button(/成本分析/, p.locator('.result-set'))
    .first()
    .waitFor()
  apply(trash, { action: 'restore', id: trash.trash({}).items[0].id })
  await refresh()
  await rows.waitFor()
  assert.equal(await counter('成本分析'), '1')
  await click('全部场景', rail)
  await click('类型 · Skills')
  const after = fileList(root)
  await click('管理场景', rail)
  await click('移除「短片制作」', dialog)
  await dialog.getByText(/仍有 2 项/).waitFor()
  await click('上移「成本分析」', dialog)
  assert.ok(await button('上移「成本分析」', dialog).evaluate((n) => n === document.activeElement))
  await shot('scene-settings')
  await click('完成', dialog)
  const order = () => rail.locator('button span').allTextContents()
  assert.deepEqual(await order(), ['成本分析', '短片制作'])
  await reopen()
  assert.deepEqual(await order(), ['成本分析', '短片制作'])
  assert.deepEqual(fileList(root), after)
  const other = fixture()
  try {
    fs.cpSync(root, other.root, { recursive: true })
    await p.route('**/api/library', (route) => route.fulfill({ json: other.db.list() }))
    await reopen()
    assert.deepEqual(await order(), ['短片制作', '成本分析'])
    await click('管理场景', rail)
    assert.doesNotMatch(await dialog.innerText(), /留待使用/)
    await click('完成', dialog)
    await p.unroute('**/api/library')
  } finally {
    other.cleanup()
  }
  await reopen()
  assert.deepEqual(await order(), ['成本分析', '短片制作'])
  const literal = 'contexts/项目/镜头.md'
  write(
    join(root, literal),
    setFields('# 镜头', { scenes: ['未设场景', '例子甲', '例子乙', '例子丙', '例子丁', '例子戊'] }),
  )
  await refresh()
  await click('展开全部场景', rail)
  await click('场景 · 未设场景', rail)
  assert.equal(await rows.count(), 1)
  assert.equal(await rows.getAttribute('data-path'), literal)
  await click('未设场景', rail)
  assert.equal(await rows.count(), 0)
  await click('全部场景', rail)
  await p.evaluate((k) => localStorage.setItem(k, '{broken'), key)
  await reopen()
  await rail.getByText(/无法读取本机场景偏好/).waitFor()
  assert.equal((await order())[0], '短片制作')
  await p.addInitScript((k) => {
    const old = Storage.prototype.setItem
    Storage.prototype.setItem = function (name, value) {
      if (name === k) throw new DOMException('denied')
      return old.call(this, name, value)
    }
  }, key)
  await reopen()
  await click('管理场景', rail)
  await name.fill('仅本次')
  await click('添加场景', dialog)
  await dialog.getByText(/场景偏好未保存/).waitFor()
  await click('完成', dialog)
  await click('资产库', p.locator('nav'))
  await click('批量选择')
  await hit(field('选择「分镜规则」'))
  await click('设置分类')
  await dialog.locator('#batch-scenes option[value="仅本次"]').waitFor({ state: 'attached' })
  await click('取消', dialog)
}

export async function batchSelection(f) {
  const { p, url, root, open, hit, click, button, dialog, field, heading, shot, entry, paper } = f
  seed(f)
  const sop = 'sop/写作/流程.md'
  write(join(root, sop), '# 流程')
  const pristine = fileList(root)
  await open('all')
  await click('批量选择')
  assert.ok(await button('设置分类').isDisabled())
  await hit(field('选择「分镜助手」'))
  if (!f.mobile) await hit(p.locator('.more-filters'))
  const types = field('类型筛选')
  await types.selectOption('SOP')
  await hit(field('选择「流程」'))
  const summary = p.locator('.batch-strip summary')
  assert.equal(await summary.innerText(), '已选 2 项 · 隐藏 1 项')
  await summary.click()
  await click('取消选择「分镜助手」')
  assert.equal(await summary.innerText(), '已选 1 项')
  await summary.click()
  await click('设置分类')
  await heading('已选 1 项', dialog)
  assert.ok(await button('预览分类', dialog).isDisabled())
  const add = field('添加场景', dialog)
  await add.fill('写作')
  await field('移除场景', dialog).fill('写作')
  assert.ok(await button('预览分类', dialog).isDisabled())
  await field('移除场景', dialog).fill('')
  await click('预览分类', dialog)
  await heading('核对分类', dialog)
  assert.ok(await button('确认更新 0 项', dialog).isDisabled())
  await click('取消', dialog)
  await click('类型 · SOP')
  await hit(field('选择「分镜助手」'))
  await types.selectOption('SOP')
  await click('设置分类')
  await heading('已选 2 项', dialog)
  await add.fill('短片制作')
  const preview = async () => {
    const next = p.waitForResponse((r) => r.url().endsWith('/api/classification/preview'))
    await click('预览分类', dialog)
    await button('确认更新 2 项', dialog).waitFor()
    const { token } = await (await next).json()
    assert.ok(token)
    return token
  }
  const revoke = async (name, token) => {
    const cancel = p.waitForResponse((r) => r.url().endsWith('/api/classification/cancel'))
    await click(name, dialog)
    assert.ok((await cancel).ok())
    assert.equal((await post(url, 'classification/commit', { token })).status, 409)
    assert.deepEqual(fileList(root), pristine)
  }
  const first = await preview()
  const rows = dialog.locator('.classification-row')
  assert.equal(await rows.count(), 2)
  assert.match(await rows.filter({ hasText: sop }).innerText(), /写作、短片制作/)
  await shot('hidden-batch')
  await revoke('返回调整', first)
  await add.fill('短片制作, 成本分析')
  const second = await preview()
  assert.notEqual(second, first)
  await revoke('取消', second)
  await click('移入回收站')
  await button('确认移入回收站', dialog).waitFor()
  assert.equal(await dialog.locator('.review-item').count(), 2)
  await click('关闭', dialog)
  await click('组合使用')
  await heading('已选 0 项', dialog)
  await click('关闭', dialog)
  await click('退出选择')
  await click('类型 · SOP')
  await hit(entry(rule))
  await click('更多操作', paper)
  await click('删除此资产', paper)
  await button('确认移入回收站', dialog).waitFor()
  assert.equal(await dialog.locator('.review-item').count(), 1)
  assert.match(await dialog.innerText(), /分镜规则/)
  await click('关闭', dialog)
  assert.deepEqual(fileList(root), pristine)
}

export async function concurrentClassification(f) {
  const { p, ctx, root, url, db, open, click, dialog, button, field, heading, hit, shot } = f
  const good = 'cases/镜头甲.md',
    bad = 'cases/镜头乙.md',
    changed = 'cases/镜头丙.md',
    removed = 'cases/镜头丁.md'
  const invalid = '<!-- playbook:v1 {"tags":[]} -->\n'.repeat(2) + '# 镜头乙'
  const original = '# 镜头甲\n\n原文'
  const draft = original + '\n\n我的新想法'
  for (const [path, text] of [
    [good, original],
    [bad, invalid],
    [changed, '# 镜头丙'],
    [removed, '# 镜头丁'],
  ])
    write(join(root, path), text)
  const first = await ctx.newPage()
  first.setDefaultTimeout(5000)
  await first.goto(url + '/#all')
  await first.locator('[data-path="' + good + '"]').click()
  await button('编辑', first.locator('.reading')).click()
  const editor = first.locator('dialog[open]')
  await field('正文', editor).fill(draft)
  await editor.getByText('草稿已暂存', { exact: true }).waitFor()
  const head = db.drafts.list()[0]
  const originalFields = db.drafts.read(head.id).fields
  const staged = fileList(join(root, '.playbook/drafts'))
  await open('all')
  const index = p.locator('.asset-index')
  await field('当前列表内搜索').fill('镜头')
  await click('未设场景', index)
  await click('批量选择')
  assert.equal(await p.locator('.asset-row').count(), 4)
  for (const suffix of ['甲', '乙', '丙', '丁']) await hit(field('选择「镜头' + suffix + '」'))
  await click('设置分类')
  await field('添加场景', dialog).fill('短片制作')
  await click('预览分类', dialog)
  await button('确认更新 3 项', dialog).waitFor()
  await dialog.getByText('受阻', { exact: true }).waitFor()
  write(join(root, changed), '# 镜头丙\n\n外部编辑')
  apply(assetTrash(root, db), { action: 'trash', paths: [removed] })
  const trashed = fileList(join(root, '.playbook/trash'))
  await click('确认更新 3 项', dialog)
  await heading('分类结果', dialog)
  await button('重新核对未完成项（3）', dialog).waitFor()
  assert.equal(await dialog.getByText('已更新', { exact: true }).count(), 1)
  assert.equal(await dialog.getByText('需重新核对', { exact: true }).count(), 2)
  await shot('classification-conflict')
  const content = (path) => fs.readFileSync(join(root, path), 'utf8')
  assert.match(content(good), /短片制作/)
  assert.equal(content(changed), '# 镜头丙\n\n外部编辑')
  assert.equal(content(bad), invalid)
  assert.deepEqual(fileList(join(root, '.playbook/trash')), trashed)
  assert.deepEqual(fileList(join(root, '.playbook/drafts')), staged)
  const successful = fs.statSync(join(root, good)).ino
  await click('重新核对未完成项（3）', dialog)
  await heading('已选 2 项', dialog)
  assert.equal(await button('移除「' + good + '」', dialog).count(), 0)
  assert.match(await dialog.locator('.file-warning').innerText(), /镜头丁/)
  await click('预览分类', dialog)
  await button('确认更新 1 项', dialog).waitFor()
  assert.equal(await dialog.locator('.classification-row').count(), 2)
  await click('确认更新 1 项', dialog)
  await heading('分类结果', dialog)
  await click('完成', dialog)
  assert.equal(fs.statSync(join(root, good)).ino, successful)
  assert.match(content(changed), /短片制作[\s\S]*外部编辑/)
  assert.equal(await field('当前列表内搜索').inputValue(), '镜头')
  assert.equal(await button('未设场景', index).getAttribute('aria-pressed'), 'true')
  assert.equal(await button('未设场景', index).locator('small').innerText(), '1')
  assert.equal(await button('短片制作', index).locator('small').innerText(), '2')
  assert.equal(await p.locator('.asset-row').count(), 1)
  await first.bringToFront()
  await button('保存', editor).click()
  await editor
    .getByText(/版本冲突/)
    .first()
    .waitFor()
  assert.equal(await field('正文', editor).inputValue(), draft)
  assert.deepEqual(db.drafts.read(head.id).fields, originalFields)
  assert.notEqual(db.list().notes.find((n) => n.path === good).revision, originalFields.base)
  assert.match(content(good), /短片制作/)
  assert.doesNotMatch(content(good), /我的新想法/)
  await button('保留草稿退出', editor).click()
  await first.close()
}

export async function classifyImports(f) {
  const { p, home, areas, full, pack, open, click, button, dialog, field, hit, heading, shot } = f
  const names = ['one-new', 'two-update', 'three-same', 'four-fail']
  for (const name of names) full('codex', name)
  pack('library', 'two-update', '# 我的旧版')
  full('library', 'three-same')
  const source = join(areas.codex, 'four-fail', 'SKILL.md')
  const target = (name) => join(areas.library, name, 'SKILL.md')
  const first = target(names[0]),
    second = target(names[1])
  const unchanged = fileList(join(areas.library, names[2]))
  const original = fileList(home)
  const choose = async (list) => {
    await click('导入', p.locator('.asset-tools'))
    await click('扫描本机 Skill', p.locator('.menu-options'))
    for (const name of list) await hit(field('选择 ' + name + ' · Codex 用户目录', dialog))
    await click('预览收录', dialog)
    await heading('核对收录内容', dialog)
  }
  await open('all')
  await choose(names)
  await hit(dialog.getByRole('checkbox', { name: /允许覆盖「two-update/ }))
  await button('确认收录 3 项（覆盖 1 项）', dialog).waitFor()
  assert.deepEqual(fileList(home), original)
  fs.appendFileSync(source, '\n\n外部变化')
  const tools = fileList(home)
  await click('确认收录 3 项（覆盖 1 项）', dialog)
  await button('继续分类', dialog).waitFor()
  for (const text of ['已新增', '已覆盖', '已跳过', '需重新核对'])
    await dialog.getByText(text, { exact: true }).waitFor()
  await shot('mixed-import')
  assert.ok(!fs.existsSync(target(names[3])))
  const imported = fileList(areas.library)
  await click('继续分类', dialog)
  await heading('已选 2 项', dialog)
  const selected = dialog.locator('.classification-picks')
  assert.match(await selected.innerText(), /one-new/)
  assert.match(await selected.innerText(), /two-update/)
  assert.doesNotMatch(await selected.innerText(), /three-same|four-fail/)
  await click('移除「skills/one-new/SKILL.md」', dialog)
  await heading('已选 1 项', dialog)
  await field('添加标签', dialog).fill('待整理')
  await click('预览分类', dialog)
  await button('确认更新 1 项', dialog).waitFor()
  await click('取消', dialog)
  await heading('收录结果', dialog)
  assert.deepEqual(fileList(areas.library), imported)
  fs.appendFileSync(first, '\n\n收录后的修改')
  const edited = fs.readFileSync(first, 'utf8')
  await click('继续分类', dialog)
  await heading('已选 1 项', dialog)
  assert.match(await dialog.locator('.file-warning').innerText(), /one-new/)
  assert.match(await selected.innerText(), /two-update/)
  assert.doesNotMatch(await selected.innerText(), /one-new/)
  await field('添加场景', dialog).fill('成本分析')
  await click('预览分类', dialog)
  await button('确认更新 1 项', dialog).waitFor()
  fs.appendFileSync(second, '\n\n编辑保留')
  await click('确认更新 1 项', dialog)
  await button('重新核对未完成项（1）', dialog).waitFor()
  await click('重新核对未完成项（1）', dialog)
  await heading('已选 1 项', dialog)
  await click('预览分类', dialog)
  await click('确认更新 1 项', dialog)
  await dialog.getByText('已更新', { exact: true }).waitFor()
  await click('返回收录结果', dialog)
  await heading('收录结果', dialog)
  await click('完成', dialog)
  assert.equal(fs.readFileSync(first, 'utf8'), edited)
  assert.match(fs.readFileSync(second, 'utf8'), /成本分析[\s\S]*编辑保留/)
  assert.deepEqual(fileList(join(areas.library, names[2])), unchanged)
  assert.deepEqual(fileList(home), tools)
  assert.ok(!fs.existsSync(target(names[3])))
  assert.equal(f.calls.filter((c) => c.endsWith('/skill-sync/commit')).length, 1)
  await choose([names[2]])
  await click('确认跳过', dialog)
  await heading('收录结果', dialog)
  assert.equal(await button('继续分类', dialog).count(), 0)
  await click('完成', dialog)
  await choose([names[3]])
  await button('确认收录 1 项', dialog).waitFor()
  fs.appendFileSync(source, '\n\n另一版本')
  await click('确认收录 1 项', dialog)
  await heading('收录结果', dialog)
  assert.equal(await button('继续分类', dialog).count(), 0)
  await click('完成', dialog)
}

export async function namedCandidate(f) {
  const { p, root, click, button, entry, reader, open, field, hit, dialog, heading } = f
  const label = '策划，剪辑'
  const path = 'cases/测试.md'
  write(join(root, path), '# 测试')
  await open('all')
  await click('管理场景', p.locator('.asset-index'))
  await field('场景名称', dialog).fill(label)
  await click('添加场景', dialog)
  await click('完成', dialog)
  await click('批量选择')
  await hit(field('选择「测试」'))
  await click('设置分类')
  const candidate = async (id) => {
    const value = await dialog
      .locator(id + ' option')
      .evaluateAll((rows, label) => rows.find((n) => n.value.includes(label))?.value, label)
    assert.ok(value)
    return value
  }
  await field('添加场景', dialog).fill(
    (await candidate('#batch-scenes')) + ', "导演、""监制""", 成本',
  )
  await click('预览分类', dialog)
  await click('确认更新 1 项', dialog)
  await heading('分类结果', dialog)
  await click('完成', dialog)
  const check = () => f.db.list().notes[0].info.scenes
  assert.deepEqual(check(), [label, '导演、"监制"', '成本'])
  await click('退出选择')
  await hit(entry(path))
  await click('编辑', reader)
  const scene = field('场景', dialog)
  const option = await candidate('#options-场景')
  assert.ok((await scene.inputValue()).includes(option))
  await scene.fill(option + ',回顾')
  await click('保存', dialog)
  await dialog.waitFor({ state: 'hidden' })
  assert.deepEqual(check(), [label, '回顾'])
  await click('返回列表', reader)
  await click('批量选择')
  await hit(field('选择「测试」'))
  await click('设置分类')
  await field('移除场景', dialog).fill(await candidate('#batch-scenes'))
  await click('预览分类', dialog)
  await click('确认更新 1 项', dialog)
  await button('完成', dialog).waitFor()
  assert.deepEqual(check(), ['回顾'])
}
