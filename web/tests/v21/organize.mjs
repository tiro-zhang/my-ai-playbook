import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { camera, located } from './search.mjs'
import { write, fileList, post, apply } from '../transfer-fixture.mjs'
import { assetTrash } from '../../server/trash.mjs'

const scene = '短片制作'
const all = '全选当前结果'
const search = '/api/assets/skill-document-search'
const read = (root, path) => fs.readFileSync(join(root, path), 'utf8')

export async function completeJourney(f) {
  const { p, field, open, button, dialog, activate, reach, shot, base, root, url, mobile, calls } =
    f
  const dir = camera(f)
  const before = fileList(base)
  const attachments = fileList(join(dir, 'a'))
  const second = fileList(join(dir, 'b'))
  const input = field('搜索全部内容')
  const use = (name, where, reverse) => activate(button(name, where), reverse)
  const type = async (el, text) => {
    if (mobile) {
      await el.tap()
      await el.fill(text)
    } else {
      await reach(el)
      await p.keyboard.insertText(text)
    }
  }
  await open()
  await type(input, '运镜')
  await p.locator('.doc-hit').waitFor()
  await p.getByText('2 项可整理', { exact: true }).waitFor()
  await use(/展开更多命中/)
  const hit = p.locator('.doc-hit').filter({ hasText: '转场运镜' })
  await activate(hit, true)
  await located(p, '运镜')
  await use('返回上一级', p, true)
  await hit.waitFor()
  if (!mobile)
    await p.waitForFunction(
      () =>
        document.activeElement?.matches('.doc-hit') &&
        document.activeElement.textContent.includes('转场运镜'),
    )
  await use('整理结果', p, true)
  await activate(field(all))
  assert.equal(await p.locator('.batch-strip summary').innerText(), '已选 2 项')
  assert.equal(await button('移入回收站').count(), 0)
  await shot('selected')
  for (const cancel of [true, false]) {
    await use('设置分类')
    await type(field('添加场景', dialog), scene)
    const req = p.waitForResponse('**/api/classification/preview')
    await use('预览分类', dialog)
    const preview = await (await req).json()
    assert.deepEqual(preview.items.map((i) => i.path).sort(), [
      'rules/项目/移动.md',
      'skills/camera/SKILL.md',
    ])
    await button('确认更新 2 项', dialog).waitFor()
    await shot('preview')
    assert.deepEqual(fileList(base), before)
    if (cancel) {
      const revoke = p.waitForResponse('**/api/classification/cancel')
      if (mobile) await use('取消', dialog)
      else await p.keyboard.press('Escape')
      assert.ok((await revoke).ok())
      assert.equal((await post(url, 'classification/commit', { token: preview.token })).status, 409)
      assert.deepEqual(fileList(base), before)
      if (!mobile) assert.ok(await button('设置分类').evaluate((e) => e === document.activeElement))
      assert.ok(!(await p.evaluate(() => JSON.stringify(localStorage))).includes(scene))
    } else {
      await use('确认更新 2 项', dialog)
      await dialog.getByRole('heading', { name: '分类结果' }).waitFor()
      assert.equal(await dialog.getByText('已更新', { exact: true }).count(), 2)
      await use('完成', dialog)
    }
  }
  const rail = p.locator('.scene-rail')
  await button(scene, rail).waitFor()
  assert.equal(await button(scene, rail).locator('small').innerText(), '2')
  assert.equal(await input.inputValue(), '运镜')
  assert.equal(calls.filter((x) => x === '/api/classification/commit').length, 1)
  for (const path of ['skills/camera/SKILL.md', 'rules/项目/移动.md']) {
    const text = read(root, path)
    assert.match(text, /短片制作/)
    const original = Buffer.from(before['book/' + path][1], 'hex').toString()
    assert.equal(text.replace(/^<!-- playbook:v1 .* -->\n/m, ''), original)
  }
  assert.deepEqual(fileList(join(dir, 'a')), attachments)
  assert.deepEqual(fileList(join(dir, 'b')), second)
  await p.locator('.doc-hit').first().waitFor()
  await shot('done')
}

async function counts(p, visible, total, hidden = 0) {
  assert.equal(await p.locator('.current-picked').innerText(), '当前已选 ' + visible)
  assert.equal(
    await p.locator('.batch-strip summary').innerText(),
    '已选 ' + total + ' 项' + (hidden ? ' · 隐藏 ' + hidden + ' 项' : ''),
  )
}

export async function filtersAndHidden(f) {
  const { p, field, open, click, button, dialog, activate, shot, root, url, calls, base } = f
  const paths = ['cases/a.md', 'cases/b.md', 'cases/一/c.md', 'cases/二/d.md']
  const originals = [
    '# 甲\n\n第一组',
    '# 乙\n\n第一组 第二组',
    '<!-- playbook:v1 {"scenes":["短片制作"]} -->\n# 同名\n\n第二组',
    '<!-- playbook:v1 {"tags":[]} -->\n'.repeat(2) + '# 同名\n\n第二组',
  ]
  paths.forEach((path, i) => write(join(root, path), originals[i]))
  const before = fileList(base)
  await open()
  const input = field('搜索全部内容'),
    checkbox = field(all),
    summary = p.locator('.batch-strip summary')
  await input.fill('第一组')
  await activate(button('整理结果'))
  await counts(p, '0/2', 0)
  assert.ok(await button('设置分类').isDisabled())
  await activate(checkbox)
  await input.fill('第二组')
  await counts(p, '1/3', 2, 1)
  assert.ok(await checkbox.evaluate((el) => el.indeterminate))
  await activate(checkbox)
  await counts(p, '3/3', 4, 1)
  await activate(summary)
  assert.deepEqual(
    (await p.locator('.picked-path small').allTextContents()).sort(),
    paths.slice().sort(),
  )
  await shot('hidden')
  await p.keyboard.press('Escape')
  assert.equal(await p.locator('.batch-strip details[open]').count(), 0)
  assert.ok(await summary.evaluate((el) => el === document.activeElement))
  await activate(checkbox, true)
  await counts(p, '0/3', 1, 1)
  await activate(summary)
  assert.deepEqual(await p.locator('.picked-path small').allTextContents(), [paths[0]])
  await activate(button('清空全部'))
  await counts(p, '0/3', 0)
  await input.fill('第一组')
  await activate(checkbox)
  await input.fill('第二组')
  await activate(checkbox)
  await click('设置分类')
  const add = field('添加场景', dialog),
    remove = field('移除场景', dialog)
  await add.fill('  短片制作, 短片制作  ')
  await remove.fill(scene)
  assert.ok(await button('预览分类', dialog).isDisabled())
  await remove.fill('')
  const wait = p.waitForResponse('**/api/classification/preview')
  await click('预览分类', dialog)
  const plan = await (await wait).json()
  assert.deepEqual(plan.items.map((row) => row.status).sort(), [
    'blocked',
    'ready',
    'ready',
    'unchanged',
  ])
  await button('确认更新 2 项', dialog).waitFor()
  const rows = dialog.locator('.classification-row')
  assert.equal(await rows.count(), 4)
  assert.equal(await rows.filter({ hasText: paths[0] }).getByText('已隐藏').count(), 1)
  assert.deepEqual(fileList(base), before)
  await shot('mixed-preview')
  const revoke = p.waitForResponse('**/api/classification/cancel')
  await click('返回调整', dialog)
  assert.ok((await revoke).ok())
  assert.equal((await post(url, 'classification/commit', { token: plan.token })).status, 409)
  assert.equal(await add.inputValue(), '  短片制作, 短片制作  ')
  await activate(button('移除「' + paths[0] + '」', dialog))
  await click('预览分类', dialog)
  const confirm = button('确认更新 1 项', dialog)
  await confirm.waitFor()
  assert.equal(await rows.count(), 3)
  assert.deepEqual(fileList(base), before)
  await confirm.evaluate((el) => {
    el.click()
    el.click()
  })
  await dialog.getByRole('heading', { name: '分类结果' }).waitFor()
  await click('完成', dialog)
  assert.equal(calls.filter((x) => x === '/api/classification/commit').length, 1)
  for (const i of [0, 2, 3]) assert.equal(read(root, paths[i]), originals[i])
  assert.equal(read(root, paths[1]).split(scene).length, 2)
  assert.equal(await input.inputValue(), '第二组')
  await click('整理结果')
  await counts(p, '0/3', 0)
  await p.keyboard.press('Escape')
  assert.ok(await button('整理结果').evaluate((el) => el === document.activeElement))
}

export async function narrowSelection(f) {
  const { p, field, open, click, button, dialog, tap, shot, root } = f
  const paths = ['cases/演示/长文件名-' + 'a'.repeat(88) + '.md', 'cases/b.md', 'cases/c.md']
  paths.forEach((path, i) =>
    write(join(root, path), '# 视频' + (i + 1) + '\n\n' + (i > 0 ? '选段' : '段首')),
  )
  await open()
  const input = field('搜索全部内容'),
    rail = p.locator('.scene-rail')
  await input.fill('视频')
  await click('未设场景', rail)
  await click('整理结果')
  await counts(p, '0/3', 0)
  await tap(field(all))
  await input.fill('选段')
  await tap(p.locator('.batch-strip summary'))
  await counts(p, '2/2', 3, 1)
  await click('取消选择「视频2」')
  await counts(p, '1/2', 2, 1)
  assert.ok((await p.locator('.picked-path small').allTextContents()).includes(paths[0]))
  await shot('long-list')
  await click('设置分类')
  await field('添加场景', dialog).fill(scene)
  await click('预览分类', dialog)
  await button('确认更新 2 项', dialog).waitFor()
  assert.equal(await dialog.locator('.hidden-selection').count(), 1)
  await shot('long-review')
  await click('确认更新 2 项', dialog)
  await dialog.getByRole('heading', { name: '分类结果' }).waitFor()
  await shot('long-outcome')
  await click('完成', dialog)
  assert.equal(await input.inputValue(), '选段')
  assert.equal(await button('未设场景', rail).getAttribute('aria-pressed'), 'true')
  assert.equal(await p.locator('.result-set .entry').getAttribute('data-path'), paths[1])
  assert.equal(await button(scene, rail).locator('small').innerText(), '2')
  assert.ok(
    await p.evaluate(() =>
      document.activeElement.matches('.selection-entry:enabled,.results-head'),
    ),
  )
  assert.ok(!read(root, paths[1]).includes(scene))
  await shot('long-return')
}

export async function partialAndMixed(f) {
  const { p, field, open, click, button, shot, root, refresh, base } = f
  const dir = camera(f)
  write(
    join(dir, 'c.txt'),
    Array.from({ length: 14 }, (_, i) => '第' + i + '条运镜注释').join('\n'),
  )
  write(join(root, 'inbox/灵感.md'), '# 运镜灵感\n\n仅收件箱')
  const original = fileList(base)
  const input = field('搜索全部内容'),
    checkbox = field(all),
    pick = field('选择「运镜规则」')
  const paths = p.locator('.result-set .entry')
  await open('search')
  for (const fail of [false, true]) {
    let release
    const gate = new Promise((resolve) => {
      release = resolve
    })
    await p.route(
      '**' + search,
      async (route) => {
        await gate
        if (fail) await route.fulfill({ status: 500, json: { error: '模拟中断' } })
        else await route.continue()
      },
      { times: 1 },
    )
    const request = p.waitForRequest('**' + search)
    await input.fill('运镜')
    await request
    assert.equal(await paths.count(), 2)
    assert.equal(await p.locator('.result-count').innerText(), '已找到 2 条')
    await click('整理结果')
    assert.ok(await checkbox.isDisabled())
    await pick.check()
    await counts(p, '1/1', 1)
    release()
    if (fail) {
      const partial = field('选择已找到的 1 项')
      await partial.waitFor()
      assert.equal(await p.locator('.result-count').innerText(), '已找到 2 条')
      await partial.uncheck()
      await partial.check()
      await counts(p, '1/1', 1)
      await p.locator('.document-status summary').click()
      assert.match(await p.locator('.document-status').innerText(), /skills\/camera\/SKILL.md/)
      await shot('partial')
      await click('重新检索')
    }
    await p.locator('.doc-hit').first().waitFor()
    assert.equal(await paths.count(), 3)
    assert.equal(await p.locator('.asset-pick input').count(), 2)
    await counts(p, '1/2', 1)
    assert.ok(await checkbox.evaluate((e) => e.indeterminate))
    await refresh()
    await p.locator('.doc-hit').first().waitFor()
    await counts(p, '1/2', 1)
    await checkbox.check()
    await click(/展开更多命中/)
    const more = button('继续查看 · c.txt')
    await more.click()
    await p.locator('.doc-hit').filter({ hasText: '第11条' }).waitFor()
    await more.click()
    await p.locator('.doc-hit').filter({ hasText: '第13条' }).waitFor()
    assert.equal(await more.count(), 0)
    assert.equal(await p.locator('.doc-hit').count(), 17)
    await counts(p, '2/2', 2)
    await click('卡片视图')
    await counts(p, '2/2', 2)
    await click('退出整理')
    assert.equal(await input.inputValue(), '运镜')
    await paths.filter({ hasText: '运镜灵感' }).click()
    await click('返回列表')
    assert.equal(await input.inputValue(), '运镜')
    await input.fill('')
  }
  for (const term of ['仅收件箱', '不存在的词']) {
    await input.fill(term)
    await p
      .getByText(term === '仅收件箱' ? '收件箱记录仅可阅读' : '没有符合条件的条目', { exact: true })
      .waitFor()
    assert.ok(await button('整理结果').isDisabled())
    assert.equal(await field(all).count(), 0)
  }
  assert.deepEqual(fileList(base), original)
}

export async function staleSelection(f) {
  const { p, field, open, click, button, dialog, shot, root, db, refresh } = f
  const a = 'cases/甲.md',
    b = 'cases/乙.md'
  write(join(root, a), '# 甲\n\n原文')
  write(join(root, b), '# 乙')
  const trash = assetTrash(root, db)
  await open('all')
  await click('批量选择')
  await field(all).check()
  await click('卡片视图')
  await p.locator('[data-path="' + b + '"]').click()
  await click('返回列表')
  await counts(p, '2/2', 2)
  write(join(root, a), '# 甲\n\n外部编辑')
  await refresh()
  await p.locator('.selection-stale').waitFor()
  assert.ok(await field('选择「甲」').isDisabled())
  assert.ok(await button('移入回收站').isDisabled())
  await click('设置分类')
  await field('添加场景', dialog).fill(scene)
  await click('预览分类', dialog)
  await button('确认更新 1 项', dialog).waitFor()
  await dialog.getByText('需重新核对', { exact: true }).waitFor()
  await click('取消', dialog)
  await p.locator('.batch-strip summary').click()
  await click('取消选择「甲」')
  await field('选择「甲」').check()
  await counts(p, '2/2', 2)
  apply(trash, { action: 'trash', paths: [a] })
  await refresh()
  await p.locator('.selection-stale').waitFor()
  await counts(p, '1/1', 2, 1)
  apply(trash, { action: 'restore', id: trash.trash({}).items[0].id })
  await refresh()
  assert.ok(await field('选择「甲」').isDisabled())
  assert.ok(await field('选择「乙」').isChecked())
  await shot('stale-selection')
  await click('退出选择')
  await click('批量选择')
  await counts(p, '0/2', 0)
  await field(all).check()
  const fresh = db.list()
  await p.route(
    '**/api/library',
    (route) => route.fulfill({ json: { ...fresh, libraryId: 'separate' } }),
    { times: 1 },
  )
  await refresh()
  await button('批量选择').waitFor()
  await click('批量选择')
  await counts(p, '0/2', 0)
  assert.equal(read(root, a), '# 甲\n\n外部编辑')
}

export async function sceneAssociation(f) {
  const { p, field, open, click, button, dialog, tap, shot, root, refresh, base } = f
  const rail = p.locator('.scene-rail'),
    input = field('搜索全部内容')
  const manage = () => click('管理场景', rail)
  const add = async (name) => {
    await field('场景名称', dialog).fill('  ' + name + '  ')
    await click('添加场景', dialog)
    await dialog.getByText('已添加「' + name + '」').waitFor()
    assert.ok(
      await button('关联资产「' + name + '」', dialog).evaluate(
        (el) => el === document.activeElement,
      ),
    )
  }
  const start = (name) => click('关联资产「' + name + '」', dialog)
  const quoted = '策划，剪辑'
  const empty = fileList(base)
  await open()
  await manage()
  await add(quoted)
  await start(quoted)
  await counts(p, '0/0', 0)
  assert.ok(await button('设置分类').isDisabled())
  await click('取消关联')
  assert.deepEqual(fileList(base), empty)
  const a = 'cases/a.md',
    b = 'cases/b.md',
    c = 'cases/c.md'
  const unchanged = '<!-- playbook:v1 {"scenes":["策划，剪辑"]} -->\n# 原有'
  write(join(root, a), unchanged)
  write(join(root, b), '# 视频入门')
  write(join(root, c), '# 另一个资产')
  write(join(root, 'inbox/todo.md'), '# 视频待办')
  const before = fileList(base)
  await refresh()
  await input.fill('视频')
  await click('未设场景', rail)
  await click('卡片视图')
  await manage()
  await add(scene)
  await shot('associate')
  await start(scene)
  await counts(p, '0/1', 0)
  assert.ok((await p.locator('.association').innerText()).includes(scene))
  await tap(field(all))
  await click('设置分类')
  assert.equal(await field('添加场景', dialog).inputValue(), scene)
  await click('取消', dialog)
  await click('清除筛选')
  await click('列表视图')
  await counts(p, '1/3', 1)
  await click('取消关联')
  assert.equal(await button('未设场景', rail).getAttribute('aria-pressed'), 'true')
  assert.equal(await button('卡片视图').getAttribute('aria-pressed'), 'true')
  assert.equal(await input.inputValue(), '视频')
  assert.equal(await button(scene, rail).count(), 0)
  assert.ok(await button('管理场景', rail).evaluate((el) => el === document.activeElement))
  assert.deepEqual(fileList(base), before)
  await p.reload()
  await p.locator('.lamp.connected').waitFor()
  await click('返回首页', p.locator('.result-set'))
  await manage()
  assert.match(await dialog.locator('li').filter({ hasText: scene }).innerText(), /0 项/)
  await start(quoted)
  await counts(p, '0/3', 0)
  assert.equal(await p.locator('.asset-pick small').innerText(), '已关联')
  await tap(field('选择「视频入门」'))
  await shot('existing-scene')
  await click('设置分类')
  assert.equal(await field('添加场景', dialog).inputValue(), '"策划，剪辑"')
  assert.equal(await field('移除场景', dialog).count(), 0)
  await click('预览分类', dialog)
  await click('确认更新 1 项', dialog)
  await click('查看场景', dialog)
  await p
    .locator('.criteria')
    .getByText(/策划，剪辑/)
    .waitFor()
  assert.equal(await p.locator('.result-set .entry').count(), 2)
  assert.equal(read(root, a), unchanged)
  assert.match(read(root, b), /"scenes":\s*\["策划，剪辑"\]/)
  assert.equal(read(root, c), '# 另一个资产')
  await shot('view-scene')
}

export async function remainingScene(f) {
  const { p, open, field, click, button, root, dialog, shot } = f
  const rail = p.locator('.scene-rail'),
    input = field('搜索全部内容')
  for (const n of [1, 2, 3]) write(join(root, 'cases/' + n + '.md'), '# 视频' + n)
  await open()
  await input.fill('视频')
  await click('未设场景', rail)
  await click('整理结果')
  await field('选择「视频1」').check()
  await field('选择「视频2」').check()
  for (const n of [2, 1]) {
    if (n === 1) await field(all).check()
    await click('设置分类')
    await field('添加场景', dialog).fill(scene)
    await click('预览分类', dialog)
    await click('确认更新 ' + n + ' 项', dialog)
    await click('继续整理', dialog)
    const left = n === 2 ? 1 : 0
    await counts(p, '0/' + left, 0)
    assert.equal(await button('未设场景', rail).getAttribute('aria-pressed'), 'true')
    assert.equal(await input.inputValue(), '视频')
    assert.equal(await button(scene, rail).locator('small').innerText(), String(3 - left))
    assert.equal(await p.locator('.result-set .entry').count(), left)
    assert.ok(await p.locator('.results-head').evaluate((el) => el === document.activeElement))
  }
  await p.getByText('没有符合条件的条目', { exact: true }).waitFor()
  await shot('empty-preserved')
  await click('清除筛选')
  await counts(p, '0/3', 0)
  await click('退出整理')
  assert.equal(await p.locator('.batch-strip').count(), 0)
}

export async function protectInput(f) {
  const { p, field, open, button, dialog, activate, reach, mobile, root, db, shot } = f
  const path = 'rules/项目/分镜.md'
  const content = '# 镜头规则\n\n旧正文'
  write(join(root, path), content)
  await open()
  const edit = async (el, text) => {
    if (mobile) {
      await el.tap()
      await el.fill(text)
    } else {
      await reach(el)
      await p.keyboard.insertText(text)
    }
  }
  await edit(field('搜索全部内容'), '镜头')
  const use = (name, where, reverse) => activate(button(name, where), reverse)
  await use('整理结果')
  await activate(field(all))
  await activate(p.locator('.batch-strip summary'))
  await use('设置分类')
  await edit(field('添加场景', dialog), scene)
  await use('预览分类', dialog)
  await button('确认更新 1 项', dialog).waitFor()
  if (mobile) {
    await use('取消', dialog)
    await activate(p.locator('.batch-strip summary'))
    await use('退出整理')
  } else {
    await p.keyboard.press('Escape')
    await p.locator('.batch-strip details[open]').waitFor()
    await p.keyboard.press('Escape')
    await counts(p, '1/1', 1)
    await p.keyboard.press('Escape')
  }
  await activate(p.locator('.result-set .entry'))
  await use('编辑', p.locator('.reading'))
  await edit(field('正文', dialog), '未保存的改动')
  if (mobile) await use('关闭', dialog)
  else await p.keyboard.press('Escape')
  await button('继续编辑', dialog).waitFor()
  await shot('protected')
  assert.match(await field('正文', dialog).inputValue(), /未保存的改动/)
  await use('保留草稿退出', dialog)
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(db.drafts.list().length, 1)
  assert.ok(JSON.stringify(db.drafts.read(db.drafts.list()[0].id)).includes('未保存的改动'))
  assert.equal(read(root, path), content)
}

export async function retryAndRecovery(f) {
  const { p, ctx, field, open, button, dialog, root, click, url, shot } = f
  const paths = ['cases/a.md', 'cases/b.md', 'cases/c.md']
  const [ok, conflict, uncertain] = paths
  paths.forEach((path, i) => write(join(root, path), '# 复核' + i + '\n\n原文'))
  await open()
  await field('搜索全部内容').fill('复核')
  await click('整理结果')
  await field(all).check()
  await click('设置分类')
  await field('添加场景', dialog).fill('  短片制作, 短片制作, "策划，剪辑"')
  await click('预览分类', dialog)
  await button('确认更新 3 项', dialog).waitFor()
  const other = await ctx.newPage()
  other.setDefaultTimeout(6500)
  await other.goto(url + '/#all')
  await other.locator('[data-path="' + conflict + '"]').click()
  await button('编辑', other.locator('.reading')).click()
  const editor = other.locator('dialog[open]')
  await field('正文', editor).fill('# 复核1\n\n第二窗口刚补充的说明')
  await button('保存', editor).click()
  await editor.waitFor({ state: 'detached' })
  const external = read(root, conflict)
  assert.match(external, /第二窗口刚补充的说明/)
  const target = join(root, uncertain)
  const rename = fs.renameSync,
    readBytes = fs.readFileSync
  let miss = false,
    observed = false
  // Only fail the server's very first read after writing the third temporary file.
  try {
    fs.renameSync = (from, to) => {
      rename(from, to)
      if (to === target) miss = true
    }
    fs.readFileSync = (path, ...args) => {
      if (miss && path === target) {
        observed = true
        miss = false
        throw Error('模拟回读中断')
      }
      return readBytes(path, ...args)
    }
    await click('确认更新 3 项', dialog)
    await dialog.getByText('需核对磁盘', { exact: true }).waitFor()
  } finally {
    fs.readFileSync = readBytes
    fs.renameSync = rename
  }
  assert.ok(observed)
  await dialog.getByText('需重新核对', { exact: true }).waitFor()
  await dialog.getByText('已更新', { exact: true }).waitFor()
  assert.equal(read(root, conflict), external)
  const completed = [ok, uncertain].map((path) => fs.statSync(join(root, path)).ino)
  await click('重新核对未完成项（1）', dialog)
  const latest = dialog.locator('.retry-entries pre')
  await latest.waitFor()
  assert.equal(await latest.innerText(), external)
  await shot('latest-entry')
  const pending = p.waitForRequest('**/api/classification/preview')
  await click('预览分类', dialog)
  assert.deepEqual(
    (await pending).postDataJSON().items.map((i) => i.path),
    [conflict],
  )
  await click('确认更新 1 项', dialog)
  await click('完成', dialog)
  assert.deepEqual(
    [ok, uncertain].map((path) => fs.statSync(join(root, path)).ino),
    completed,
  )
  for (const path of paths) {
    const saved = read(root, path)
    assert.match(saved, /"scenes":\s*\["短片制作","策划，剪辑"\]/)
    if (path === conflict) assert.match(saved, /第二窗口刚补充的说明/)
  }
  await other.close()
}
