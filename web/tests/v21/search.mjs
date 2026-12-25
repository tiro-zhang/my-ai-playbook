import assert from 'node:assert/strict'
import { join } from 'node:path'
import fs from 'node:fs'
import { fileList, write } from '../transfer-fixture.mjs'
import { setFields } from '../../shared/markdown.mjs'

const api = '/api/assets/skill-document-search'
const skill = 'skills/camera/SKILL.md'
const rule = 'rules/项目/移动.md'
const pad = Array.from({ length: 40 }, (_, i) => '留出足够距离 ' + i + '。').join('\r\n\r\n')
const body =
  '\uFEFF---\r\ncustom: retained\r\n---\r\n第一段提示词\r\n\r\n# 例子\r\n\r\n## 检查\r\n\r\n运镜 甲\r\n\r\n' +
  pad +
  '\r\n\r\n## 检查\r\n\r\n转场运镜 乙 其他内容\r\n\r\n[详细说明](../b/guide.md)\r\n\r\n' +
  pad
export function camera(f) {
  const dir = f.pack('library', 'camera', '# 镜头助手\n\n成本评估方法。')
  write(join(f.root, rule), '# 运镜规则\n\n保留正文。')
  write(join(dir, 'a/guide.md'), body)
  write(join(dir, 'b/guide.md'), '# 补充\n\n运镜 丙\n\n分开看三笔账')
  return dir
}

export async function located(p, word) {
  await p.waitForFunction((word) => {
    const el = document.querySelector('.paper .located')
    if (!el || el.textContent !== word) return false
    const r = el.getBoundingClientRect(),
      paper = el.closest('.paper').getBoundingClientRect()
    return (
      r.bottom > Math.max(paper.top, 0) &&
      r.top < Math.min(paper.bottom, innerHeight) &&
      r.right > 0 &&
      r.left < innerWidth
    )
  }, word)
}

export async function searchAndRead(f) {
  const { p, base, open, field, tap, click, button, shot, mobile, paper, calls } = f
  camera(f)
  const before = fileList(base)
  await open()
  const input = field('搜索全部内容')
  await input.fill('运镜')
  await p.locator('.doc-hit').waitFor()
  assert.deepEqual(
    await p.locator('.result-set .entry').evaluateAll((els) => els.map((el) => el.dataset.path)),
    [rule, skill],
  )
  await click(/展开更多命中/)
  const hit = p.locator('.doc-hit').filter({ hasText: '转场运镜' })
  await hit.waitFor()
  assert.equal(await p.locator('.doc-hit').count(), 3)
  assert.equal(await hit.locator('mark').innerText(), '运镜')
  await shot('hits')
  await tap(hit)
  await located(p, '运镜')
  assert.match(
    await paper.locator('.markdown .located').evaluate((n) => n.parentElement.textContent),
    /乙/,
  )
  await shot('second-heading')
  assert.equal(calls.filter((c) => c === '/api/assets/skill-file').length, 1)
  assert.equal(calls.filter((c) => c === '/api/assets/files').length, 1)
  await click('复制当前文件')
  await p.waitForFunction(() => window.writes.length === 1)
  assert.equal(await p.evaluate(() => window.writes[0]), body)
  assert.ok(!decodeURIComponent(p.url()).includes('guide.md'))
  const navigation = await p.evaluate(() =>
    JSON.stringify([history.state, localStorage, sessionStorage]),
  )
  assert.ok(!navigation.includes('转场运镜') && !navigation.includes('其他内容'))
  const visits = await p.evaluate(() =>
    JSON.parse(localStorage[Object.keys(localStorage).find((key) => key.startsWith('visits-'))]),
  )
  assert.deepEqual(
    visits.map((v) => v.path),
    [skill],
  )
  if (!mobile) {
    await p.goBack()
    await hit.waitFor()
    await p.waitForFunction(
      () =>
        document.activeElement?.matches('.doc-hit') &&
        document.activeElement.textContent.includes('转场运镜'),
    )
    assert.equal(await input.inputValue(), '运镜')
    await p.goForward()
    await located(p, '运镜')
    assert.match(await paper.locator('.located').evaluate((n) => n.parentElement.textContent), /乙/)
    await click('详细说明', paper)
    await paper.locator('.markdown').getByText('补充', { exact: true }).waitFor()
    await click('返回上一级')
    await paper.locator('.markdown .located').waitFor()
  }
  await click('返回列表')
  await hit.waitFor()
  await click('卡片视图')
  await p.locator('.asset-card .doc-hit').first().waitFor()
  await shot('card-hits')
  await tap(p.locator('.asset-card .doc-hit').last())
  await located(p, '运镜')
  await click('返回上一级')
  await input.fill('a/guide.md')
  await p.locator('.doc-hit').filter({ hasText: '打开文件' }).waitFor()
  assert.equal(await p.locator('.doc-hit mark').innerText(), 'a/guide.md')
  await tap(p.locator('.doc-hit'))
  await paper.locator('.markdown').getByText('例子', { exact: true }).waitFor()
  assert.equal(await paper.locator('.located').count(), 0)
  await click('返回列表')
  await tap(p.locator('[data-path="' + skill + '"]'))
  await paper.getByText('成本评估方法。').waitFor()
  await click('返回列表')
  assert.deepEqual(fileList(base), before)
}

export async function scopes(f) {
  const { p, open, field, click, calls, pack, root, db } = f
  const dir = camera(f)
  const dir2 = pack('library', 'side', '# 另一份')
  const other = 'skills/side/SKILL.md'
  for (const path of [skill, other]) {
    const text = fs.readFileSync(join(root, path), 'utf8')
    write(join(root, path), setFields(text, { tags: ['视频'], scenes: ['镜头设计'] }))
  }
  write(join(dir, 'asset.md'), 'C++ 起始\n\n## 模板\n\n{{镜头}}')
  write(join(dir2, 'first.md'), '运镜 C++')
  write(join(dir2, 'second.md'), '{{镜头}}')
  const note = db.list().notes.find((n) => n.path === skill)
  db.favorite({ path: skill, active: true, revision: note.revision })
  await open()
  const input = field('搜索全部内容')
  await input.dispatchEvent('compositionstart')
  await input.fill('测')
  await p.waitForTimeout(350)
  assert.equal(calls.filter((c) => c === api).length, 0)
  await input.dispatchEvent('compositionend')
  await input.fill('视频 c++ {{镜头}}')
  await p.locator('.doc-hit').waitFor()
  assert.equal(await p.locator('.result-set .entry').count(), 1)
  await click(/展开更多命中/)
  assert.deepEqual(await p.locator('.doc-excerpt mark').allTextContents(), ['C++', '{{镜头}}'])
  assert.match(await p.locator('.entry .matches').innerText(), /视频/)
  await input.fill('分开看三笔账')
  await p.getByText('分开看三笔账').first().waitFor()
  await input.fill('成本评估方法')
  await p.locator('[data-path="' + skill + '"]').waitFor()
  await input.fill('分开看三笔账')
  await input.press('Enter')
  await p.waitForURL('**/#search')
  await p.locator('.doc-hit').waitFor()
  await click('清空搜索词')
  assert.equal(await p.locator('.doc-hit').count(), 0)
  await click('资产库')
  await field('当前列表内搜索').fill('分开看三笔账')
  await p.locator('.doc-hit').waitFor()
  const requests = calls.filter((c) => c === api).length
  if (!f.mobile) await p.locator('.more-filters').click()
  await field('类型筛选').selectOption('Agent 规则')
  await p.getByText('没有符合条件的条目').waitFor()
  await p.waitForTimeout(300)
  assert.equal(calls.filter((c) => c === api).length, requests)
  await click('我的收藏')
  await field('场景筛选').selectOption('镜头设计')
  await field('标签筛选').selectOption('视频')
  await field('当前列表内搜索').fill('运镜')
  await p.locator('.doc-hit').first().waitFor()
  assert.equal(await p.locator('.entry').count(), 1)
  await p.locator('.doc-hit').first().click()
  await located(p, '运镜')
  await click('返回列表')
  await click('浏览历史')
  await field('当前列表内搜索').fill('运镜')
  await p.locator('.doc-hit').first().waitFor()
  assert.equal(await p.locator('.entry').count(), 1)
}

export async function delayedSearch(f) {
  const { p, open, field, click } = f
  camera(f)
  await open()
  const input = field('搜索全部内容')
  let release
  const stop = new Promise((r) => {
    release = r
  })
  await p.route('**' + api, async (route) => {
    const request = route.request().postDataJSON()
    if (request.query === '早') {
      const response = await route.fetch()
      await stop
      await route.fulfill({ response }).catch(() => {})
    } else if (request.query === '旧服务')
      await route.fulfill({ status: 404, json: { error: '操作不可用' } })
    else await route.continue()
  })
  const begun = p.waitForRequest('**' + api)
  await input.fill('早')
  await begun
  assert.equal(await p.getByText('没有符合条件的条目').count(), 0)
  await p.getByText(/正在查找包内文档/).waitFor()
  const counter = p.locator('.result-count')
  assert.equal(await counter.innerText(), '查找中')
  await input.fill('转场运镜')
  await p.locator('.doc-hit').waitFor()
  release()
  await p.waitForTimeout(200)
  assert.equal(await input.inputValue(), '转场运镜')
  assert.equal(await counter.innerText(), '1 条')
  assert.ok(await input.evaluate((n) => n === document.activeElement))
  assert.equal(await p.locator('.doc-hit').count(), 1)
  await input.fill('旧服务')
  await p.getByText(/部分文档未检索/).click()
  await p.getByText(/请重启本机工作台/).waitFor()
  assert.equal(await counter.innerText(), '结果不完整')
  assert.equal(await p.getByText('没有符合条件的条目').count(), 0)
  await click('清空搜索词')
  assert.equal(await p.locator('.document-status').count(), 0)
}

export async function staleRead(f) {
  const { p, open, field, click } = f
  const dir = camera(f)
  await open()
  const input = field('搜索全部内容')
  await input.fill('分开看三笔账')
  await p.locator('.doc-hit').waitFor()
  write(join(dir, 'b/guide.md'), '三笔新账')
  await p.locator('.doc-hit').click()
  await p.getByText('文件已变化，请重新检索').waitFor()
  assert.equal(
    await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('visits-')).length),
    0,
  )
  await click('重新检索')
  await p.getByText('没有符合条件的条目').waitFor()
  await input.fill('三笔新账')
  const hit = p.locator('.doc-hit')
  await hit.waitFor()
  let release
  const pause = new Promise((r) => {
    release = r
  })
  await p.route('**/api/assets/skill-file', async (route) => {
    const response = await route.fetch()
    await pause
    await route.fulfill({ response }).catch(() => {})
  })
  const begun = p.waitForRequest('**/api/assets/skill-file')
  await hit.click()
  await begun
  await input.fill('另一项')
  release()
  await p.getByText('没有符合条件的条目').waitFor()
  assert.equal(await p.locator('.reading').count(), 0)
  assert.equal(
    await p.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('visits-'))),
    false,
  )
}

export async function sourcePositions(f) {
  const { p, open, field, click, tap, shot, paper } = f
  const dir = camera(f)
  write(join(dir, 'long.txt'), '开头\r\n'.repeat(120) + '右'.repeat(200) + '瞄准点')
  write(join(dir, 'large.md'), 'x'.repeat(2 ** 20) + '\r\n标记片段')
  write(
    join(dir, 'unsafe.md'),
    '# 脚本\n\n<script>window.UNSAFE = true</script>\n\n![禁止加载](https://example.invalid/x)\n\n正文 <mark>示例片段</mark>',
  )
  await open('all')
  for (const word of ['第一段提示词', '瞄准点', '标记片段', '示例片段']) {
    await field('当前列表内搜索').fill(word)
    await p.locator('.doc-hit').filter({ hasText: word }).waitFor()
    if (word === '示例片段') assert.equal(await p.locator('.doc-hit script').count(), 0)
    await tap(p.locator('.doc-hit'))
    await located(p, word)
    if (word === '瞄准点' || word === '标记片段') await paper.locator('.raw .located').waitFor()
    assert.ok(!(await p.evaluate(() => window.UNSAFE)))
    await shot('located-' + word)
    await click('返回列表')
  }
}

export async function returnAfterRefresh(f) {
  const { root, pack, p, button, tap, click, shot, open, field, refresh, mobile } = f
  const dir = pack('library', 'demo', '# 演示包')
  for (let i = 0; i < 46; i++) write(join(root, 'cases/' + i + '.md'), '# 入口共用 ' + i)
  const source = join(dir, 'ref.txt')
  write(source, Array.from({ length: 14 }, (_, i) => '入口共用 第' + i + '处').join('\n'))
  await open()
  const query = field('搜索全部内容')
  await query.fill('入口共用')
  await click(/展开更多命中/)
  await click('继续查看 · ref.txt')
  const target = p.locator('.doc-hit').filter({ hasText: '第11处' })
  await target.waitFor()
  for (const keep of [true, false]) {
    await target.scrollIntoViewIfNeeded()
    await tap(target)
    await located(p, '入口共用')
    let release
    const hold = new Promise((resolve) => {
      release = resolve
    })
    await p.route(
      '**' + api,
      async (route) => {
        await hold
        await route.continue().catch(() => {})
      },
      { times: 1 },
    )
    const sent = p.waitForRequest('**' + api)
    await refresh()
    await sent
    await click('返回上一级')
    await p.locator('.document-status').waitFor()
    if (!keep) await tap(query)
    release()
    await target.waitFor()
    if (keep) {
      const box = await target.boundingBox()
      assert.ok(box.y >= 0 && box.y + box.height <= p.viewportSize().height)
      assert.ok(await target.evaluate((e) => e === document.activeElement))
      await shot('after-refresh')
    } else {
      assert.ok(await query.evaluate((e) => e === document.activeElement))
    }
  }
  const visits = await p.evaluate(() => JSON.stringify(localStorage))
  write(source, '目标已改')
  await tap(target)
  const failed = p.locator('.hit-failure')
  await failed.waitFor()
  const box = await failed.boundingBox()
  assert.ok(box.y > 0 && box.y + box.height <= p.viewportSize().height - (mobile ? 55 : 0))
  assert.equal(await p.evaluate(() => JSON.stringify(localStorage)), visits)
  assert.equal(await p.locator('.paper').count(), 0)
  await shot('local-retry')
  if (mobile) await click('重新检索', failed)
  else {
    await p.keyboard.press('Tab')
    assert.ok(await button('重新检索', failed).evaluate((e) => e === document.activeElement))
    await p.keyboard.press('Enter')
  }
  await p.locator('.document-status').waitFor()
  await p.locator('.document-status').waitFor({ state: 'detached' })
  assert.equal(await p.locator('.doc-hit,.hit-failure').count(), 0)
  assert.equal(await p.locator('.result-set .entry').count(), 46)
}

export async function ownedActions(f) {
  const { field, p, open, button, click, db, home, dialog, shot } = f
  const dir = camera(f)
  const originals = fileList(dir),
    tools = fileList(home)
  const reader = p.locator('.reading')
  await open()
  const input = field('搜索全部内容')
  await input.fill('分开看三笔账')
  await p.locator('.doc-hit').click()
  await located(p, '分开看三笔账')
  await click('加入收藏', reader)
  await button('取消收藏', reader).waitFor()
  assert.deepEqual(db.list().favorites, [skill])
  await button('同步此 Skill', reader).and(p.locator(':enabled')).click()
  await dialog.getByRole('checkbox', { name: /Codex/ }).check()
  const preview = p.waitForRequest('**/api/skill-sync/preview')
  await click('预览同步', dialog)
  await dialog.getByRole('heading', { name: '核对同步内容' }).waitFor()
  const request = (await preview).postDataJSON()
  assert.equal(request.personal.path, skill)
  assert.deepEqual(
    request.items.map((i) => [i.root, i.name]),
    [['library', 'camera']],
  )
  assert.match(await dialog.innerText(), /3 个文件/)
  await shot('owned-sync')
  await click('关闭', dialog)
  await click('返回上一级', reader)
  await p.locator('.doc-hit').waitFor()
  assert.deepEqual(fileList(home), tools)
  assert.deepEqual(fileList(dir), originals)
  assert.equal(await input.inputValue(), '分开看三笔账')
  await p.locator('.doc-hit').click()
  await located(p, '分开看三笔账')
  await p.goBack()
  await p.locator('.doc-hit').waitFor()
  write(join(dir, 'b/guide.md'), '同目录下的新内容，不能套用原定位')
  await p.goForward()
  await reader.getByText(/版本已变化/).waitFor()
  assert.equal(await reader.locator('.located').count(), 0)
  assert.ok(!(await reader.innerText()).includes('同目录下的新内容'))
  await click('返回并重新检索', reader)
  await p.getByText('没有符合条件的条目').waitFor()
  assert.equal(await input.inputValue(), '分开看三笔账')
}
