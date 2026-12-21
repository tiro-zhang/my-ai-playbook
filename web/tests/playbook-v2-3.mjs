import assert from 'node:assert/strict'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { setFields } from '../shared/markdown.mjs'
import { materialSection } from '../shared/materials.mjs'
import { assetTrash } from '../server/trash.mjs'
import { snapshots, story } from './snapshot-fixture.mjs'
import { apply, write, fileList, post } from './transfer-fixture.mjs'

const browser = await chromium.launch({ channel: 'chrome' })
const shots = fs.mkdtempSync(join(tmpdir(), 'playbook-v23-ui-'))
console.log('screenshots', shots)
const scene = '视频创作'
const rule = 'rules/项目/制作规则.md'
const background = 'contexts/项目/项目背景.md'
const prompt = 'prompts/创作/预算提示.md'
const skill = 'skills/video-cost/SKILL.md'
const baseText = '只核对选中镜头。\n  保持 {{时长}}'
const latest = '先检查时长，再估算成本。'
const promptBody = '请估算 {{镜头}} 的费用。'
const ruleText = (value) =>
  setFields('# 制作规则\n\n内部备注不复制\n\n' + materialSection(value), {
    scenes: [scene],
    tags: ['视频'],
  })
const expected = (value) =>
  '[提示词] 预算提示\n' + promptBody + '\n\n[Agent 规则] 制作规则\n' + value
const stored = (root, file = 'scene-combinations') =>
  JSON.parse(fs.readFileSync(join(root, '.playbook', file + '.json'), 'utf8')).items
const real = (root) =>
  ['skills', 'rules', 'contexts', 'prompts', '.playbook/plugins'].map((x) =>
    fileList(join(root, x)),
  )
async function scenario(test, mobile = false) {
  if (process.argv.length > 2 && !process.argv.slice(2).includes(test.name)) return
  const f = snapshots()
  const { root } = f
  write(join(root, rule), ruleText(baseText))
  write(join(root, background), '# 项目背景\n\n' + materialSection('保留背景。\r\n  第二行。'))
  write(
    join(root, prompt),
    '# 预算提示\n\n```js\n忽略\n```\n## 可直接复制的提示词\n\n```text\n' + promptBody + '\n```',
  )
  f.pack('library', 'video-cost', '# 积分分析\n\n只供查看')
  write(join(root, 'inbox/临时.md'), '# 收件箱记录')
  story(f.plugin('cinema', '1.0'))
  f.plugin('cinema', '2.0')
  const plugins = await f.save()
  const base = await f.listen()
  const errors = [],
    requests = []
  const context = await browser.newContext({
    viewport: mobile ? { width: 375, height: 812 } : { width: 1440, height: 960 },
    reducedMotion: 'reduce',
    isMobile: mobile,
    hasTouch: mobile,
  })
  context.setDefaultTimeout(4800)
  await context.addInitScript(() => {
    window.writes = []
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text) => {
          if (window.denied) throw Error('denied')
          window.writes.push(text)
        },
      },
    })
  })
  context.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)))
  await context.route('**/*', (r) => {
    const req = r.request()
    if (!req.url().startsWith(base + '/')) {
      errors.push(req.url())
      return r.abort()
    }
    if (req.method() === 'POST') requests.push([new URL(req.url()).pathname, req.postData()])
    return r.continue()
  })
  async function windowFor() {
    const p = await context.newPage()
    const dlg = p.locator('dialog[open]').last()
    const button = (name, root = dlg) =>
      root.getByRole('button', { name, exact: typeof name === 'string' })
    const click = (name, root) => button(name, root).click()
    const go = async (loc) => {
      await p.goto(base + '/#' + loc)
      await p.locator('.lamp.connected').waitFor()
    }
    const read = async (path) => {
      await go('read/' + encodeURIComponent(path))
      await p.locator('.paper .location').filter({ hasText: path }).waitFor()
    }
    const sceneList = async () => {
      await go('home')
      await click(scene, p.locator('.scene-rail'))
      await click(/任务组合/, p.locator('.task-scene'))
      await button('新建组合').waitFor()
    }
    const open = (name) => dlg.locator('.task-open').filter({ hasText: name }).click()
    const pick = (path, cls = '.task-options') =>
      dlg
        .locator(cls + ' label')
        .filter({ hasText: path })
        .locator('input')
    const field = (name) => dlg.getByLabel(name, { exact: true })
    const shot = async (label) => {
      const overflow = await p.evaluate(() =>
        [
          document.documentElement,
          ...document.querySelectorAll('dialog[open],.task-panel,.task-panel .manage-body'),
        ]
          .filter((e) => e.scrollWidth > e.clientWidth + 1)
          .map((e) => [e.className, e.clientWidth, e.scrollWidth]),
      )
      await p.screenshot({ path: join(shots, label + '.png') })
      assert.deepEqual(overflow, [])
    }
    return { p, dlg, click, button, go, read, sceneList, open, pick, field, shot }
  }
  const w = await windowFor()
  try {
    await test({ ...w, windowFor, f, plugins, requests, base })
    assert.deepEqual(errors, [])
    assert.ok(
      requests.every(([path]) => !/(install|extract|sync|scan|collect)/.test(path)),
      JSON.stringify(requests.map(([x]) => x)),
    )
    for (const [path, data] of requests)
      if (/^\/api\/(relationships|combinations)/.test(path))
        assert.doesNotMatch(data, /备注不复制|只核对选中|费用。|whole|许可|preview|content"/)
    console.log('passed', test.name)
  } catch (e) {
    console.error('page', w.p.url(), errors)
    console.error((await w.p.locator('body').innerText()).slice(-700))
    await w.p.screenshot({ path: join(shots, 'failure.png') })
    throw e
  } finally {
    await context.close()
    f.cleanup()
  }
}

async function lifecycle({
  p,
  dlg,
  read,
  click,
  button,
  go,
  pick,
  field,
  sceneList,
  shot,
  open,
  f,
  windowFor,
  plugins,
}) {
  const { root } = f
  const original = real(root)
  await read(rule)
  await click('添加关联', p)
  await field('查找关联资产').fill('video-cost')
  await dlg.locator('.relation-options button').click()
  await click('取消')
  assert.equal(fs.existsSync(join(root, '.playbook/relationships.json')), false)
  await click('添加关联', p)
  await dlg.locator('.relation-options button').filter({ hasText: skill }).click()
  await click('确认关联')
  await p.locator('.asset-relations .task-open').click()
  await p.locator('.paper .location').filter({ hasText: skill }).waitFor()
  await p.reload()
  await p.locator('.asset-relations .task-open').filter({ hasText: rule }).click()
  await p.locator('.paper .location').filter({ hasText: rule }).waitFor()
  await go('all')
  await click('组合使用', p)
  for (const path of [rule, background, prompt]) await pick(path, '.compose-matches').check()
  await click('保存为组合')
  await click('取消')
  assert.equal(await dlg.locator('.chosen-items li').count(), 3)
  await click('保存为组合')
  await field('组合场景').selectOption(scene)
  await field('组合名称').fill('制作前预算')
  await pick(skill).check()
  await field('成员类型').selectOption('plugins')
  await pick('cinema · 1.0').check()
  await shot('editor')
  await click('保存组合')
  await dlg.getByText(/已保存组合/).waitFor()
  await click('取消')
  await click('组合使用', p)
  assert.equal(await dlg.locator('.chosen-items li').count(), 0)
  await click('取消')
  await sceneList()
  await click('新建组合')
  await field('组合名称').fill('制作前预算')
  await pick(rule).check()
  assert.ok(await button('保存组合').isDisabled())
  await field('组合名称').fill('混合式制作')
  await click('保存组合')
  await dlg.getByText(/已保存组合/).waitFor()
  await shot('saved')
  await click('返回')
  await read(rule)
  const related = p.getByRole('region', { name: '所属任务组合' })
  await related.getByText('混合式制作').waitFor()
  assert.equal(await related.locator('button').count(), 2)
  await shot('relations')
  await related.getByText('制作前预算').click()
  await pick(background, '.task-members').uncheck()
  const promptRow = () => dlg.locator('.task-members li').filter({ hasText: prompt })
  await click('上移', promptRow())
  await click('上移', promptRow())
  await shot('use')
  const companion = (path) => dlg.locator('.task-row').filter({ hasText: path })
  await click('查看', companion(skill))
  await p.locator('.paper .location').filter({ hasText: skill }).waitFor()
  await click('返回任务清单', p)
  await p.waitForFunction(() => document.activeElement?.textContent === '查看')
  assert.ok(!(await pick(background, '.task-members').isChecked()))
  await click('查看', companion('cinema · 1.0'))
  await p.locator('.plugin-page h1').filter({ hasText: 'cinema' }).waitFor()
  assert.ok(p.url().endsWith(plugins.find((x) => x.version === '1.0').id))
  await p.goBack()
  await p.waitForFunction(() => document.activeElement?.textContent === '查看')
  assert.match(
    await p.evaluate(() => document.activeElement.closest('.task-row').textContent),
    /cinema/,
  )
  assert.ok(!(await pick(background, '.task-members').isChecked()))
  await click('预览组合')
  const preview = dlg.locator('[aria-label="复制预览"]')
  assert.equal(await preview.textContent(), expected(baseText))
  assert.deepEqual(real(root), original)
  const other = await windowFor()
  await other.read(rule)
  const n = f.db.list().notes.find((n) => n.path === rule)
  const result = await post(new URL(other.p.url()).origin, 'save', {
    path: rule,
    content: ruleText(latest),
    revision: n.revision,
  })
  assert.equal(result.status, 200)
  await click('复制组合内容')
  await click('核对新版本')
  assert.deepEqual(await p.evaluate(() => window.writes), [])
  await click('使用新版本')
  await click('预览组合')
  assert.equal(await preview.textContent(), expected(latest))
  await click('复制组合内容')
  await dlg.getByText('已复制', { exact: true }).waitFor()
  assert.deepEqual(await p.evaluate(() => window.writes), [expected(latest)])
  await click('完成')
  await click('返回')
  await click('解除关联「' + skill + '」', p)
  await click('取消')
  await click('解除关联「' + skill + '」', p)
  await click('确认解除')
  await p
    .locator('.asset-relations .task-open')
    .filter({ hasText: skill })
    .waitFor({ state: 'hidden' })
  assert.deepEqual(stored(root, 'relationships'), [])
  assert.equal(stored(root).length, 2)
  await sceneList()
  await click('删除组合「制作前预算」')
  await click('确认删除')
  await dlg.getByText(/已删除组合/).waitFor()
  assert.deepEqual(
    stored(root).map((x) => x.name),
    ['混合式制作'],
  )
  await open('混合式制作')
  await dlg.getByText(/版本已变化 · 核对新版本/).click()
  await click('使用新版本')
  await click('预览组合')
  assert.equal(await preview.textContent(), '[Agent 规则] 制作规则\n' + latest)
  await click('复制组合内容')
  await dlg.getByText('已复制', { exact: true }).waitFor()
  assert.deepEqual(await p.evaluate(() => window.writes), [
    expected(latest),
    '[Agent 规则] 制作规则\n' + latest,
  ])
  assert.deepEqual(real(root).slice(0, 1), original.slice(0, 1))
  assert.deepEqual(real(root).slice(2), original.slice(2))
}

async function narrow({ p, dlg, go, click, button, pick, field, read, shot, open, f }) {
  const label = '重复使用的任务清单' + '测试'.repeat(28)
  await read(rule)
  await button('添加关联', p).tap()
  await dlg.locator('.relation-options button').filter({ hasText: skill }).tap()
  await button('确认关联').tap()
  await p.locator('.asset-relations .task-open').waitFor()
  await shot('375-linked')
  await go('home')
  await button('管理场景', p.locator('.scene-rail')).tap()
  await shot('375-manager')
  await button('任务组合「' + scene + '」').tap()
  await button('新建组合').tap()
  await field('组合名称').fill(label)
  await pick(rule).tap()
  await pick(background).tap()
  await pick(skill).tap()
  await shot('375-editor')
  await button('保存组合').tap()
  await dlg.getByText(/已保存组合/).waitFor()
  await shot('375-list')
  await open(label)
  await pick(rule, '.task-members').waitFor()
  await button('上移', dlg.locator('.task-members li').last()).tap()
  await pick(rule, '.task-members').tap()
  await shot('375-session')
  await button('查看').tap()
  await p.locator('.paper .location').filter({ hasText: skill }).waitFor()
  await shot('375-companion')
  await button('返回任务清单', p).tap()
  await p.waitForFunction(() => document.activeElement?.textContent === '查看')
  assert.ok(!(await pick(rule, '.task-members').isChecked()))
  await button('预览组合').tap()
  const preview = dlg.locator('[aria-label="复制预览"]')
  assert.equal(await preview.textContent(), '[上下文] 项目背景\n保留背景。\r\n  第二行。')
  await shot('375-preview')
  await button('复制组合内容').tap()
  await dlg.getByText('已复制', { exact: true }).waitFor()
  await click('完成')
  await click('返回')
  await click('返回')
  await dlg.getByText('管理场景', { exact: true }).waitFor()
  await click('完成')
  assert.equal(stored(f.root)[0].materials[0].path, rule)
}

async function concurrency({
  p,
  dlg,
  click,
  button,
  field,
  sceneList,
  pick,
  windowFor,
  f,
  open,
  go,
  read,
  shot,
}) {
  await sceneList()
  await click('新建组合')
  await field('组合名称').fill('资料包')
  await pick(skill).check()
  await click('保存组合')
  await dlg.getByText(/已保存组合/).waitFor()
  await open('资料包')
  assert.ok(await button('预览组合').isDisabled())
  await click('返回')
  const other = await windowFor()
  await other.sceneList()
  await other.click('编辑「资料包」')
  await other.field('组合名称').fill('旧编辑')
  await click('编辑「资料包」')
  await pick(background).check()
  await pick(rule).check()
  await click('上移', dlg.locator('.task-members li').filter({ hasText: rule }))
  await field('组合名称').fill('新定义')
  await click('保存修改')
  await dlg.getByText(/已保存组合/).waitFor()
  await other.p.bringToFront()
  await other.click('保存修改')
  await other.dlg.getByText(/其他窗口已更新/).waitFor()
  assert.equal(await other.field('组合名称').inputValue(), '旧编辑')
  await other.click(/重新读取/)
  await other.p.waitForFunction(
    () => document.querySelector('[aria-label="组合名称"]').value === '新定义',
  )
  await other.click('取消')
  const [item] = stored(f.root)
  assert.deepEqual(
    item.materials.map((x) => x.path),
    [rule, background],
  )
  await click('删除组合「新定义」')
  await click('取消')
  await click('返回')
  write(join(f.root, rule), setFields(ruleText(latest), { scenes: [] }))
  await p.reload()
  const rail = p.locator('.scene-rail')
  await button('管理场景', rail).waitFor()
  assert.equal(await button(scene, rail).count(), 0)
  await click('管理场景', rail)
  await click('任务组合「' + scene + '」')
  await open('新定义')
  assert.ok(await button('预览组合').isDisabled())
  await click('返回')
  await click('编辑「新定义」')
  await dlg.locator('summary').filter({ hasText: '核对新版本' }).click()
  await click('更新引用')
  await click('保存修改')
  await dlg.getByText(/已保存组合/).waitFor()
  await open('新定义')
  assert.ok(await button('预览组合').isEnabled())
  await pick(rule, '.task-members').uncheck()
  await click('返回')
  await open('新定义')
  assert.ok(await pick(rule, '.task-members').isChecked())
  await click('返回')
  await click('返回')
  await click('完成')
  await read(rule)
  await p.getByText('新定义', { exact: true }).waitFor()
  const trash = assetTrash(f.root, f.db)
  apply(trash, { action: 'trash', paths: [background] })
  await p.locator('.asset-relations .task-open').filter({ hasText: '新定义' }).click()
  await dlg.getByText('已移走或不可用', { exact: true }).waitFor()
  assert.ok(await button('预览组合').isDisabled())
  await pick(background, '.task-members').uncheck()
  await click('预览组合')
  assert.equal(
    await dlg.locator('[aria-label="复制预览"]').textContent(),
    '[Agent 规则] 制作规则\n' + latest,
  )
  await click('取消')
  await click('返回')
  apply(trash, { action: 'restore', id: trash.trash({}).items[0].id })
  await p.locator('.asset-relations .task-open').filter({ hasText: '新定义' }).click()
  await dlg.locator('summary').filter({ hasText: '核对新版本' }).waitFor()
  assert.ok(await button('预览组合').isDisabled())
  await shot('restore')
  assert.equal(stored(f.root).length, 1)
}

async function keyboard({ p, dlg, button, read, pick, field, go, shot }) {
  async function tabTo(locator) {
    await locator.waitFor()
    for (let i = 0; i < 120; i++) {
      if (await locator.evaluate((n) => n === document.activeElement)) return
      await p.keyboard.press('Tab')
    }
    assert.fail('Tab cannot reach ' + (await locator.evaluate((n) => n.outerHTML.slice(0, 180))))
  }
  async function key(locator, k = 'Enter') {
    await tabTo(locator)
    await p.keyboard.press(k)
  }
  async function focus(locator, where) {
    await locator.waitFor()
    const current = () => locator.evaluate((n) => n === document.activeElement)
    if (!(await current()))
      await p.evaluate(
        () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
      )
    assert.ok(
      await current(),
      where +
        ' · 实际焦点 ' +
        (await p.evaluate(() => document.activeElement.outerHTML.slice(0, 150))),
    )
  }
  await read(rule)
  const add = button('添加关联', p)
  await key(add)
  await key(dlg.locator('.relation-options button').filter({ hasText: skill }))
  await key(button('确认关联'))
  await dlg.waitFor({ state: 'hidden' })
  await focus(add, '关联后返回')
  await go('home')
  await key(button(scene, p.locator('.scene-rail')))
  const entry = button(/任务组合/, p.locator('.task-scene'))
  await key(entry)
  await key(button('新建组合'))
  await tabTo(field('组合名称'))
  await p.keyboard.insertText('键盘清单')
  await key(pick(rule), 'Space')
  await key(pick(background), 'Space')
  await key(pick(skill), 'Space')
  await key(button('保存组合'))
  await dlg.getByText(/已保存组合/).waitFor()
  const open = dlg.locator('.task-open').filter({ hasText: '键盘清单' })
  await key(open)
  await key(button('下移', dlg.locator('.task-members li').first()))
  await key(button('查看'))
  await key(button('返回任务清单', p))
  await p.waitForFunction(() => document.activeElement?.textContent === '查看')
  await key(button('预览组合'))
  await dlg.locator('[aria-label="复制预览"]').waitFor()
  await shot('keyboard-preview')
  await p.keyboard.press('Escape')
  await focus(button('预览组合'), '关闭预览')
  await p.keyboard.press('Escape')
  await focus(open, '返回所选组合')
  await p.keyboard.press('Escape')
  await focus(entry, '返回场景入口')
  await read(skill)
  await key(button('解除关联「' + rule + '」', p))
  await key(button('确认解除'))
  await dlg.waitFor({ state: 'hidden' })
  await focus(add, '解除后返回')
}

async function faults({
  p,
  dlg,
  go,
  click,
  button,
  pick,
  field,
  sceneList,
  open,
  read,
  shot,
  f,
  plugins,
}) {
  const path = 'rules/项目/全文.md'
  const content = '# 另行核对\n\n私有说明与备注。'
  const value = '[Agent 规则] 另行核对\n' + content
  const records = join(f.root, '.playbook', 'scene-combinations.json')
  const pairs = join(f.root, '.playbook', 'relationships.json')
  write(join(f.root, path), content)
  await go('all')
  await click('组合使用', p)
  await pick(path, '.compose-matches').check()
  await click('预览组合')
  await click('核对全文')
  await click('使用全文')
  await click('保存为组合')
  await field('组合场景').selectOption(scene)
  await field('组合名称').fill('需核对全文')
  await field('成员类型').selectOption('plugins')
  await pick('cinema · 1.0').check()
  await click('保存组合')
  await dlg.getByText(/已保存组合/).waitFor()
  await click('取消')
  const first = fs.readFileSync(records, 'utf8')
  assert.doesNotMatch(first, /私有说明|whole|preview|content|许可|chosen|skipped/)
  const mismatched = JSON.parse(first)
  mismatched.items[0].companions[0].version = '2.0'
  write(records, JSON.stringify(mismatched))
  await sceneList()
  await open('需核对全文')
  await dlg.getByText(/插件引用与快照不符/).waitFor()
  assert.ok(await button('查看').isDisabled())
  await click('返回')
  write(records, first)
  write(join(f.location(plugins.find((x) => x.version === '1.0')), 'plugin.json'), 'damaged')
  await open('需核对全文')
  await dlg.getByText(/插件快照缺失或校验失败/).waitFor()
  assert.ok(await button('查看').isDisabled())
  assert.doesNotMatch(await dlg.innerText(), /cinema · 2\.0/)
  await click('预览组合')
  await button('核对全文').waitFor()
  assert.ok(await button('预览组合').isDisabled())
  await click('核对全文')
  await click('使用全文')
  await click('预览组合')
  const preview = dlg.locator('[aria-label="复制预览"]')
  assert.equal(await preview.textContent(), value)
  await p.route('**/api/library', (r) => r.abort(), { times: 1 })
  await click('复制组合内容')
  await dlg.getByText(/请重新连接资料库后重试/).waitFor()
  assert.equal(await preview.textContent(), value)
  await p.evaluate(() => {
    window.denied = true
  })
  await click('复制组合内容')
  assert.equal(await field('手动复制').inputValue(), value)
  assert.deepEqual(await p.evaluate(() => window.writes), [])
  assert.doesNotMatch(
    await p.evaluate(() => JSON.stringify([history.state, location.href])),
    /私有说明|whole|preview|chosen|skipped/,
  )
  await shot('manual')
  await click('取消')
  await click('返回')
  await click('返回')
  assert.equal(fs.readFileSync(records, 'utf8'), first)
  write(pairs, 'broken')
  await read(path)
  await p.reload()
  const relations = p.getByRole('region', { name: '手动关联' })
  const combos = p.getByRole('region', { name: '所属任务组合' })
  await relations.getByText(/无法读取 relationships/).waitFor()
  assert.ok(await button('添加关联', p).isDisabled())
  await combos.getByText('需核对全文').waitFor()
  assert.equal(fs.readFileSync(pairs, 'utf8'), 'broken')
  fs.unlinkSync(pairs)
  await click('重试', relations)
  await button('添加关联', p).click()
  await click('取消')
  write(records, 'unknown')
  await p.reload()
  await combos.getByText(/无法读取 scene-combinations/).waitFor()
  assert.equal(fs.readFileSync(records, 'utf8'), 'unknown')
  write(records, first)
  await click('重试', combos)
  await combos.getByText('需核对全文').click()
  await click('预览组合')
  await button('核对全文').waitFor()
  assert.ok(await button('预览组合').isDisabled())
}

async function lostResponse({ p, dlg, click, button, field, sceneList, pick, read, f }) {
  await sceneList()
  await click('新建组合')
  await field('组合名称').fill('丢失回包')
  await pick(rule).check()
  await p.route(
    '**/api/combinations/save',
    async (r) => {
      const response = await r.fetch()
      assert.equal(response.status(), 200)
      await r.abort()
    },
    { times: 1 },
  )
  await click('保存组合')
  await dlg.getByText(/无法确认写入结果/).waitFor()
  await click('重新读取')
  await dlg.getByText(/同名/).waitFor()
  assert.ok(await button('保存组合').isDisabled())
  await click('取消')
  await click('返回')
  await read(rule)
  const region = p.getByRole('region', { name: '所属任务组合' })
  await region.getByText('丢失回包').waitFor()
  await p.route('**/api/combinations/list?*', (r) => r.abort())
  await p.evaluate(() => window.dispatchEvent(new Event('focus')))
  await region.getByText(/无法读取任务组合/).waitFor()
  assert.equal(await region.getByText('丢失回包').count(), 1)
  await p.unroute('**/api/combinations/list?*')
  await click('重试', region)
  await region.getByRole('alert').waitFor({ state: 'hidden' })
  assert.deepEqual(
    stored(f.root).map((x) => x.name),
    ['丢失回包'],
  )
}

async function isolation({ p, dlg, click, field, sceneList, pick, open, f, base }) {
  await sceneList()
  await click('新建组合')
  await field('组合名称').fill('原资料库')
  await pick(rule).check()
  await click('保存组合')
  await dlg.getByText(/已保存组合/).waitFor()
  const db = f.db.list()
  const { libraryId } = db
  const route = '/api/combinations/list?libraryId=' + libraryId
  const older = await (await fetch(base + route)).json()
  const edited = await post(base, 'combinations/save', {
    libraryId,
    revision: older.revision,
    item: { ...older.items[0], name: '更新后的清单' },
  })
  assert.equal(edited.status, 200)
  // Hold the older list until the library refresh has fetched the updated definition.
  let releaseList
  const oldList = new Promise((resolve) => {
    releaseList = resolve
  })
  await p.route(
    '**/api/combinations/list?*',
    async (r) => {
      await oldList
      await r.fulfill({ json: older })
    },
    { times: 1 },
  )
  await open('原资料库')
  await dlg.locator('.task-open').filter({ hasText: '更新后的清单' }).waitFor()
  releaseList()
  await dlg.getByRole('heading', { name: '更新后的清单' }).waitFor()
  await click('预览组合')
  await dlg.locator('[aria-label="复制预览"]').waitFor()
  // A copy response from the original library arrives after switching to another one.
  let release
  const held = new Promise((resolve) => {
    release = resolve
  })
  let calls = 0
  await p.route('**/api/library', async (r) => {
    if (++calls === 2) return r.fulfill({ json: { ...db, libraryId: 'other' } })
    if (calls === 1) await held
    await r.fulfill({ json: db })
  })
  const reading = p.waitForRequest('**/api/library')
  await click('复制组合内容')
  await reading
  const focus = () => p.evaluate(() => window.dispatchEvent(new Event('focus')))
  await focus()
  await p.waitForFunction(() => history.state.playbook.owner === 'other')
  assert.equal(await dlg.count(), 0)
  const late = p.waitForResponse('**/api/library')
  release()
  await late
  await focus()
  await p.waitForFunction((id) => history.state.playbook.owner === id, db.libraryId)
  assert.equal(await dlg.count(), 0)
  assert.deepEqual(await p.evaluate(() => window.writes), [])
  await p.keyboard.press('?')
  await dlg.waitFor()
  await p.keyboard.press('Escape')
  await dlg.waitFor({ state: 'hidden' })
  assert.equal(stored(f.root).length, 1)
}

try {
  await scenario(lifecycle)
  await scenario(narrow, true)
  await scenario(concurrency)
  await scenario(keyboard)
  await scenario(faults)
  await scenario(lostResponse)
  await scenario(isolation)
} finally {
  await browser.close()
}
