import assert from 'node:assert/strict'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { fixture, fileList, write, post } from './transfer-fixture.mjs'
import { kinds } from '../shared/materials.mjs'
import { setState } from '../shared/markdown.mjs'

const shots = fs.mkdtempSync(join(tmpdir(), 'playbook-v24-ui-'))
console.log('screenshots', shots)
const browser = await chromium.launch({ channel: 'chrome' })
const name = 'video-cost-review-for-multi-tool-campaign-archive'
const path = 'skills/' + name + '/SKILL.md'
const ref = 'rules/项目/预算资料.md'
const stable = '制作前稳定版'
const script = 'scripts/run.sh'
const readFile = (file) => fs.readFileSync(file, 'utf8')
async function scenario(test, mobile = false) {
  if (process.argv.length > 2 && !process.argv.slice(2).includes(test.name)) return
  const f = fixture()
  const { db, root } = f
  const library = f.full('library', name)
  const codex = f.full('codex', name)
  const agents = f.full('agents', name)
  const base = await f.listen()
  const { libraryId } = db.list()
  const api = async (route, data) => {
    const r = await post(base, route, { libraryId, ...data })
    const body = await r.json()
    assert.equal(r.status, 200, JSON.stringify(body))
    return body
  }
  const history = () => api('history/list', { path })
  const check = () => api('skill-sync/refresh', { sources: ['codex', 'agents'], revision: '' })
  const confirmAsset = async () => {
    const old = db.list().notes.find((n) => n.path === path)
    db.save({
      ...old,
      content: setState(old.content, '已验证'),
      verification: { libraryId, stamp: (await history()).stamp },
    })
  }
  const context = await browser.newContext({
    viewport: mobile ? { width: 375, height: 812 } : { width: 1360, height: 920 },
    reducedMotion: 'reduce',
    isMobile: mobile,
    hasTouch: mobile,
  })
  context.setDefaultTimeout(5500)
  const p = await context.newPage()
  const errors = [],
    posts = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.route('**/*', (route) => {
    const r = route.request()
    if (!r.url().startsWith(base + '/')) {
      errors.push('unexpected external request')
      return route.abort()
    }
    if (r.method() === 'POST') posts.push(new URL(r.url()).pathname)
    return route.continue()
  })
  const dlg = p.locator('dialog[open]').last()
  const btn = (label, scope = dlg) =>
    scope.getByRole('button', { name: label, exact: typeof label === 'string' })
  const hit = async (locator) => {
    await locator.and(p.locator(':enabled')).waitFor()
    if (mobile) await locator.tap()
    else await locator.press('Enter')
  }
  const click = (label, scope) => hit(btn(label, scope))
  const back = async () => {
    if (mobile) await click('返回')
    else await p.keyboard.press('Escape')
  }
  const field = (label) => dlg.getByLabel(label, { exact: true })
  const has = (text, scope = dlg) =>
    scope
      .getByText(text, { exact: typeof text === 'string' })
      .first()
      .waitFor()
  const open = async (hash) => {
    await p.goto(base + '/#' + hash)
    await p.locator('.lamp.connected').waitFor()
  }
  const read = async (file) => {
    await open('read/' + encodeURIComponent(file))
    await p.locator('.paper .location').filter({ hasText: file }).waitFor()
  }
  async function side(label) {
    await open('all')
    if (!(await p.locator('.asset-index').isVisible())) await click('切换侧栏', p)
    await click(label, p.locator('.asset-index').last())
    await has(label)
  }
  async function shot(tag) {
    await p.screenshot({
      path: join(shots, test.name + '-' + tag + (mobile ? '-375' : '') + '.png'),
    })
    const overflow = await p.evaluate(() =>
      [
        document.documentElement,
        ...document.querySelectorAll(
          'dialog[open],.manage-panel,.manage-body,.manage-footer,.care-row',
        ),
      ]
        .filter((el) => el.scrollWidth > el.clientWidth + 1)
        .map((el) => [el.className, el.scrollWidth, el.clientWidth]),
    )
    assert.deepEqual(overflow, [], tag)
  }
  async function focus(text) {
    if (!mobile)
      await p.waitForFunction((text) => document.activeElement?.textContent.trim() === text, text)
  }
  try {
    await test({
      f,
      p,
      dlg,
      btn,
      click,
      hit,
      back,
      field,
      has,
      open,
      read,
      side,
      shot,
      focus,
      posts,
      api,
      history,
      check,
      confirmAsset,
      library,
      codex,
      agents,
      root,
      mobile,
    })
    assert.deepEqual(errors, [])
    assert.ok(!fs.existsSync(join(f.base, 'executed')))
    console.log('passed', test.name, mobile ? '375' : 'desktop')
  } catch (e) {
    await p.screenshot({ path: join(shots, 'failure.png') })
    console.error(
      errors,
      (await p.locator('body').innerText()).slice(-960),
      await p.evaluate(() => document.activeElement?.outerHTML.slice(0, 180)),
    )
    throw e
  } finally {
    await context.close()
    f.cleanup()
  }
}

async function entries({ read, click, p, back, has, root, dlg, btn, field, shot, posts, hit }) {
  const assets = kinds.map((k) => (k === 'skills' ? path : k + '/隔离样例.md'))
  for (const file of [...assets, 'inbox/临时.md'])
    if (file !== path) write(join(root, file), '# 测试原文\r\n')
  for (const file of assets) {
    await read(file)
    const paper = p.locator('.paper')
    assert.equal(await btn('同步状态', paper).count(), file === path ? 1 : 0)
    await click('版本历史', paper)
    await has(/尚未留版/)
    await back()
    await dlg.waitFor({ state: 'hidden' })
  }
  await read('inbox/临时.md')
  assert.equal(await btn('版本历史', p.locator('.paper')).count(), 0)
  assert.ok(!fs.existsSync(join(root, '.playbook/asset-history')))
  const file = assets[0]
  await read(file)
  await click('版本历史', p.locator('.paper'))
  await click('保存当前版本')
  await field('版本名称').fill('   ')
  assert.ok(await btn('保存名称').isDisabled())
  await field('版本名称').fill(stable)
  await click('保存名称')
  await has(/已保存 · 1 版/)
  for (const item of ['未经观察', '修订乙']) write(join(root, file), '# ' + item + '\n')
  await click('刷新')
  await has(/检测到外部改动/)
  await click('比较版本')
  await has('CRLF')
  await has('LF')
  assert.doesNotMatch(await dlg.innerText(), /未经观察/)
  await shot('line-endings')
  await back()
  await click('保存当前版本')
  await field('版本名称').fill('乙')
  await click('保存名称')
  await has(/已保存 · 2 版/)
  write(join(root, file), '# 修订丙\n')
  await click('刷新')
  await has(/检测到外部改动/)
  await field('比较起始版本').selectOption({ index: 2 })
  await field('比较目标版本').selectOption({ index: 1 })
  await click('比较版本')
  await has('CRLF')
  await click('交换方向')
  await dlg.getByLabel('右侧原文').getByText('CRLF').waitFor()
  await back()
  const original = dlg.locator('.version-list li').filter({ hasText: stable })
  await hit(btn('预览恢复', original))
  await btn('确认恢复').and(p.locator(':enabled')).waitFor()
  await back()
  assert.equal(readFile(join(root, file)), '# 修订丙\n')
  await hit(btn('预览恢复', original))
  await click('确认恢复')
  await has(/已保存 · 4 版/)
  assert.equal(readFile(join(root, file)), '# 测试原文\r\n')
  await shot('restored')
  assert.ok(!posts.includes('/api/skill-sync/refresh'))
}

async function copies({
  p,
  dlg,
  btn,
  click,
  back,
  field,
  has,
  side,
  shot,
  focus,
  posts,
  history,
  library,
  codex,
  agents,
}) {
  async function toggle(label) {
    const target = dlg.getByLabel(label)
    await target.and(p.locator(':enabled')).waitFor()
    if (await p.evaluate(() => navigator.maxTouchPoints)) await target.tap()
    else await target.press('Space')
    await target.and(p.locator(':checked:enabled')).waitFor()
  }
  await side('同步状态')
  await has(/副本结果 · 6/)
  await field('搜索 Skill').fill('campaign')
  await field('筛选工具').selectOption('codex')
  await field('筛选状态').selectOption('unchecked')
  await has(/副本结果 · 1/)
  assert.ok(!posts.includes('/api/skill-sync/refresh'))
  await field('Codex 用户目录').check()
  await field('通用用户目录').check()
  await click('开始检查')
  await has(/当前筛选下没有副本/)
  await field('筛选状态').selectOption('')
  await has('内容一致', dlg.locator('.care-list'))
  write(join(library, script), '新脚本')
  write(join(codex, script), '工具改动')
  write(join(codex, 'extra.txt'), '工具独有')
  await click('重新检查')
  await has('双方冲突', dlg.locator('.care-list'))
  const original = await dlg.locator('.care-list .care-row').innerText()
  await shot('conflict')
  await click('个人详情')
  await has('工具副本')
  await has('库内已更新', dlg.locator('.care-list'))
  assert.equal(
    await dlg.locator('.care-list .care-row').first().innerText(),
    original.replace('个人详情\n查看差异', '').trim(),
  )
  await back()
  await focus('个人详情')
  assert.equal(await field('筛选工具').inputValue(), 'codex')
  assert.equal(await field('搜索 Skill').inputValue(), 'campaign')
  assert.equal(posts.filter((r) => r.endsWith('skill-sync/refresh')).length, 2)
  await click('查看差异')
  await has('extra.txt')
  assert.equal(await dlg.getByRole('checkbox').count(), 0)
  await click('分发到工具')
  await has(/覆盖后移除/)
  assert.ok(await btn('确认分发').isDisabled())
  await toggle(/允许覆盖/)
  await btn('确认分发').and(p.locator(':enabled')).waitFor()
  await shot('export')
  await click('收录到个人库')
  await has(/存在差异，默认跳过/)
  assert.ok(await btn('确认收录').isDisabled())
  assert.ok(!(await dlg.getByLabel(/允许覆盖/).isChecked()))
  await back()
  await focus('查看差异')
  assert.equal(readFile(join(codex, script)), '工具改动')
  assert.equal((await history()).versions.length, 0)
  const before = fileList(agents)
  await click('查看差异')
  await has('extra.txt')
  await click('收录到个人库')
  await toggle(/允许覆盖/)
  await click('确认收录')
  await has(/写后复核/)
  await back()
  await has('内容一致', dlg.locator('.care-list'))
  assert.equal(readFile(join(library, script)), '工具改动')
  assert.equal((await history()).versions.length, 2)
  assert.deepEqual(fileList(agents), before)
  await field('筛选工具').selectOption('agents')
  await has('需重新检查', dlg.locator('.care-list'))
  await click('重新检查')
  await has('库内已更新', dlg.locator('.care-list'))
  await click('查看差异')
  await has('extra.txt')
  await click('分发到工具')
  await toggle(/允许覆盖/)
  await has(/待确认共享影响/)
  assert.ok(await btn('确认分发').isDisabled())
  await toggle(/确认共享影响/)
  await click('确认分发')
  await has(/写后复核/)
  assert.deepEqual(fileList(library), fileList(agents))
  await back()
  await has('内容一致', dlg.locator('.care-list'))
}

async function inspect({
  root,
  p,
  dlg,
  btn,
  click,
  back,
  field,
  has,
  side,
  shot,
  focus,
  posts,
  api,
  history,
  confirmAsset,
  check,
  library,
  codex,
  agents,
  mobile,
}) {
  await confirmAsset()
  const named = await api('history/name', {
    path,
    stamp: (await history()).stamp,
    version: 'current',
    name: stable,
  })
  write(join(root, ref), '# 预算资料\n\n[缺失链接](缺失.md)')
  await check()
  write(join(library, script), '个人脚本乙')
  write(join(codex, script), '独立脚本丙')
  await check()
  const copies = [fileList(agents), fileList(codex)]
  const start = fileList(root)
  await side('健康检查')
  assert.equal(posts.filter((r) => r.endsWith('/health/check')).length, 0)
  await click('开始检查')
  await has(/问题列表 · 4/)
  await shot('health')
  assert.deepEqual(fileList(root), start)
  await field('问题类型').selectOption('verification')
  await field('问题影响').selectOption('review')
  await has(/问题列表 · 1/)
  await click('查看版本')
  await has(/已保存 · 2 版/)
  assert.equal(await field('比较起始版本').inputValue(), named.versions.at(-1).id)
  await click('比较版本')
  await has(/个人脚本乙/)
  await shot('versions')
  await back()
  await focus('比较版本')
  await back()
  await focus('查看版本')
  assert.equal(await field('问题类型').inputValue(), 'verification')
  await field('问题类型').selectOption('sync')
  await field('问题影响').selectOption('blocked')
  await click('查看同步状态')
  await has('双方冲突', dlg.locator('.care-list'))
  await click('查看差异')
  await has(script)
  await back()
  await focus('查看差异')
  await back()
  await focus('查看同步状态')
  assert.deepEqual(fileList(root), start)
  assert.ok(!posts.includes('/api/skill-sync/refresh'))
  await field('问题类型').selectOption('verification')
  await field('问题影响').selectOption('review')
  await click('编辑验证状态')
  let count = 0
  p.on('dialog', async (d) => {
    count++
    await d.accept()
  })
  await click('重新确认验证')
  await has(/保存时记录本次验证依据/)
  await click('保存')
  await has('健康检查')
  assert.equal(count, 1)
  await click('复检')
  await has(/问题列表 · 0/)
  await focus('问题列表 · 0')
  await field('问题影响').selectOption('')
  await field('问题类型').selectOption('sync')
  await has(/问题列表 · 2/)
  await has(/同步一致性 · 双方冲突/)
  await field('问题类型').selectOption('files')
  await click('查看原文')
  await click('查看源码')
  await has(/缺失链接/, dlg.locator('pre'))
  await back()
  write(join(root, ref), '# 更新后的预算资料')
  await click('查看原文')
  await has(/对象、权限或记录已变化/)
  await click('复检')
  await has(/问题列表 · 0/)
  assert.deepEqual([fileList(agents), fileList(codex)], copies)
  assert.equal((await history()).proofs.length, 2)
  await back()
  if (mobile) await click('返回列表')
}

async function partial({ f, root, p, api, side, click, field, has, dlg, back, shot }) {
  write(join(root, ref), '# 原预算')
  const reference = (path) => {
    const n = f.db.list().notes.find((x) => x.path === path)
    return { path, version: n.copyRevision, generation: n.generation }
  }
  const material = reference(ref),
    companion = reference(path)
  const item = {
    scene: '视频创作',
    name: '制作前预算',
    materials: [material],
    companions: [companion],
  }
  await api('combinations/save', { revision: null, item })
  await api('relationships/add', { revision: null, pair: [material, companion] })
  write(join(root, ref), '# 新预算')
  await side('健康检查')
  await click('开始检查')
  await has(/问题列表 · 2/)
  await click('核对组合')
  await has('编辑组合')
  assert.equal(await field('组合名称').inputValue(), item.name)
  await click('取消')
  await click('核对关联')
  await has(/手动关联 · 1/)
  await back()
  const record = join(root, '.playbook/relationships.json')
  const valid = readFile(record)
  write(record, 'broken record')
  await click('复检')
  await has(/上次结果，本次未能确认/)
  await has(/部分检查未完成/)
  assert.equal(await dlg.getByRole('button', { name: '核对关联' }).count(), 0)
  await shot('partial')
  write(record, valid)
  await click('复检')
  await has(/问题列表 · 2/)
  await dlg.getByRole('button', { name: '核对关联' }).waitFor()
  await p.route('**/api/health/check', async (r) => {
    if (r.request().postDataJSON().group === 'files')
      return r.fulfill({ status: 409, json: { error: '已切库' } })
    return r.continue()
  })
  await click('复检')
  await has(/资料库已切换/)
  assert.equal(await dlg.locator('.care-row').count(), 0)
}

async function lost({ p, side, field, click, has, dlg, btn, back, library, codex, history }) {
  write(join(codex, script), '工具修改')
  await side('同步状态')
  await field('Codex 用户目录').check()
  await click('开始检查')
  await has('有差异，方向未知', dlg.locator('.care-list'))
  await click('查看差异')
  await has(script)
  await click('收录到个人库')
  await dlg.getByLabel(/允许覆盖/).press('Space')
  let count = 0
  await p.route('**/api/skill-sync/commit', async (r) => {
    count++
    const response = await r.fetch()
    assert.equal(response.status(), 200)
    await r.abort('failed')
  })
  await click('确认收录')
  await has(/无法确认写入结果/)
  assert.equal(await btn('确认收录').isEnabled(), false)
  await back()
  await has('内容一致', dlg.locator('.care-list'))
  await click('重新检查')
  await has('内容一致', dlg.locator('.care-list'))
  assert.equal(readFile(join(library, script)), '工具修改')
  assert.equal(count, 1)
  assert.equal((await history()).versions.length, 2)
}

async function quoteFocus({ root, read, p, field, click, dlg }) {
  const inbox = 'inbox/整理.md'
  const body = '# 收件箱原文'
  write(join(root, inbox), body)
  await read(inbox)
  await click('整理为…', p.locator('.reading'))
  await click('上下文', p.locator('.reading'))
  // Delay a paint as the user moves directly to notes after inserting the source.
  await dlg.locator('.source-block button').evaluate((button) => {
    const prior = window.requestAnimationFrame
    const queue = []
    window.requestAnimationFrame = (callback) => queue.push(callback)
    try {
      button.click()
    } finally {
      window.requestAnimationFrame = prior
    }
    window.paint = () => queue.forEach((callback) => callback(performance.now()))
  })
  await field('备注').focus()
  await p.evaluate(() => window.paint())
  await p.keyboard.insertText('仅备注')
  assert.equal(await field('背景正文').inputValue(), body)
  assert.equal(await field('备注').inputValue(), '仅备注')
}

async function keyboard({ read, p, btn, dlg, has, back, focus, shot }) {
  await read(path)
  const first = btn('版本历史', p.locator('.paper'))
  await first.focus()
  await p.keyboard.press('Enter')
  await has(/尚未留版/)
  await p.keyboard.press('Tab')
  await focus('保存当前版本')
  await p.keyboard.press('Enter')
  await has('保存名称')
  await p.keyboard.press('Tab')
  await p.keyboard.insertText('键盘稳定版')
  await p.keyboard.press('Enter')
  await has(/已保存 · 1 版/)
  await back()
  await focus('版本历史')
  await p.keyboard.press('Tab')
  await focus('同步状态')
  await p.keyboard.press('Enter')
  await has(/副本结果 · 6/)
  await p.keyboard.press('Tab')
  await p.keyboard.press('Space')
  assert.ok(await dlg.getByLabel('Codex 用户目录').isChecked())
  await p.keyboard.press('Tab')
  await p.keyboard.press('Space')
  for (let i = 0; i < 5; i++) await p.keyboard.press('Tab')
  await focus('开始检查')
  await p.keyboard.press('Enter')
  await has('内容一致', dlg.locator('.care-list'))
  assert.equal(await dlg.locator('.care-tag.positive').count(), 2)
  await shot('selected')
  await back()
  await focus('同步状态')
}

try {
  await scenario(quoteFocus)
  await scenario(keyboard)
  await scenario(entries)
  await scenario(copies)
  await scenario(copies, true)
  await scenario(inspect)
  await scenario(inspect, true)
  await scenario(partial)
  await scenario(lost)
} finally {
  await browser.close()
}
