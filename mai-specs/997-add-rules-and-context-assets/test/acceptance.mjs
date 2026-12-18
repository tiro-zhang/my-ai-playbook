// 在当前构建上运行。V1_SNAPSHOT 指向带 web/dist 的实施前工作台副本，仅用作只读对照。
import assert from 'node:assert/strict'
import { test, after, before } from 'node:test'
import fs from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createHash, randomUUID } from 'node:crypto'
import { chromium } from 'playwright'

const repository = fileURLToPath(new URL('../../../', import.meta.url))
const disposable = (name) =>
  fs.realpathSync(fs.mkdtempSync(join(tmpdir(), 'accept-997-' + name + '-')))
const tmp = disposable('fixtures')
const evidence = disposable('evidence')
const mkdir = (path) => fs.mkdirSync(path, { recursive: true })
const read = (path) => fs.readFileSync(path, 'utf8')
const sha = (data) => createHash('sha256').update(data).digest('hex')
const digest = (path) => sha(fs.readFileSync(path))
const write = (path, bytes) => {
  mkdir(dirname(path))
  fs.writeFileSync(path, bytes)
}
function tree(root) {
  const entries = {}
  function list(path) {
    const full = join(root, path)
    const st = fs.lstatSync(full, { bigint: true })
    if (st.isDirectory()) {
      entries[path] = ['directory', Number(st.mode)]
      for (const child of fs.readdirSync(full).sort()) list(join(path, child))
    } else {
      const id = st.isFile()
        ? digest(full)
        : st.isSymbolicLink()
          ? fs.readlinkSync(full)
          : 'special'
      entries[path] = [id, Number(st.mode), String(st.mtimeNs)]
    }
  }
  list('')
  return entries
}
const code = [
  'web/server',
  'web/shared',
  'web/src',
  'web/ui',
  'web/dist/workbench/main.js',
  'web/dist/workbench/main.css',
  'web/index.html',
  'web/package.json',
  'templates',
]
const version = () =>
  sha(
    JSON.stringify(
      code.flatMap((part) =>
        Object.entries(tree(join(repository, part))).map(([file, [hash]]) => [
          join(part, file),
          hash,
        ]),
      ),
    ),
  )
const homeForChrome = join(tmp, 'browser')
mkdir(homeForChrome)
process.env.HOME = homeForChrome
let browser, app, initial
before(async () => {
  initial = version()
  app = (await import('../../../web/server/main.mjs')).app
  browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--disable-gpu', '--disable-background-networking'],
    env: { ...process.env, HOME: homeForChrome },
  })
  console.log('Node', process.version, 'Chrome', browser.version(), '快照', initial)
  console.log('证据目录', evidence)
})
after(async () => {
  await browser?.close()
  fs.rmSync(tmp, { recursive: true, force: true })
  assert.equal(version(), initial, '执行期间服务、前端或模板发生变化，请使用同一构建重新核对')
})

const role = (scope, name, kind = 'button') =>
  scope.getByRole(kind, { name, exact: typeof name === 'string' })
const click = (scope, name) => role(scope, name).click()
const field = (scope, name) => scope.getByLabel(name, { exact: typeof name === 'string' })
const check = (scope, name) => role(scope, name, 'checkbox')
const dialog = (p) => p.locator('dialog[open]').last()
const reader = (p) => p.locator('.reading')
const entry = (p, path) => p.locator('button[data-path="' + path + '"]')
const visible = (scope, text) =>
  scope
    .getByText(text, { exact: typeof text === 'string' })
    .first()
    .waitFor()
const closed = (p) => p.locator('dialog[open]').waitFor({ state: 'hidden' })
const address = (path) => 'read/' + encodeURIComponent(path)
const copies = (p) => p.evaluate(() => window.clip)
const denied = (p, value = true) =>
  p.evaluate((v) => {
    window.deny = v
  }, value)
const noLeak = (text, values) => {
  for (const s of values) assert(!text.includes(s), '发现不应出现的虚构标记')
}
async function expectCopy(p, text) {
  await p.waitForFunction((x) => window.clip.at(-1) === x, text)
  assert.equal((await copies(p)).at(-1), text)
}
async function shot(p, label) {
  // Wait for Chrome's touch highlight to fade before taking evidence.
  if (p.viewportSize().width === 375) await new Promise((resolve) => setTimeout(resolve, 250))
  await p.screenshot({ path: join(evidence, label + '.png'), animations: 'disabled' })
  const issues = await p.evaluate(() =>
    [
      ...document.querySelectorAll(
        'html, dialog[open], .manage-body, .manage-panel, .reading, .paper, .listing',
      ),
    ]
      .filter((e) => e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 2)
      .map((e) => [e.className || e.tagName, e.scrollWidth - e.clientWidth]),
  )
  assert.deepEqual(issues, [], label + ' 页面横向溢出')
}
async function sandbox(t, mobile = false) {
  const base = fs.mkdtempSync(join(tmp, 'case-'))
  const root = join(base, 'book'),
    home = join(base, 'user')
  mkdir(home)
  fs.cpSync(join(repository, 'templates'), join(root, 'templates'), { recursive: true })
  const out = join(base, 'external')
  mkdir(out)
  const fixture = (path, text) => write(join(root, path), text)
  const file = (path) => read(join(root, path))
  const requests = [],
    errors = [],
    logs = [],
    blocked = []
  let server, url
  const context = await browser.newContext({
    viewport: mobile ? { width: 375, height: 812 } : { width: 1440, height: 960 },
    isMobile: mobile,
    hasTouch: mobile,
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  })
  const stop = async () => {
    if (!server?.listening) return
    await new Promise((resolve) => server.close(resolve))
  }
  async function launch(factory = app) {
    await stop()
    server = factory(root, { home })
    await new Promise((resolve, reject) =>
      server.on('error', reject).listen(0, '127.0.0.1', resolve),
    )
    const port = server.address().port
    assert(![4321, 4322, 4323].includes(port))
    url = 'http://127.0.0.1:' + port
  }
  t.after(async () => {
    try {
      if (!t.passed)
        for (const [i, p] of context.pages().entries()) {
          await p
            .screenshot({ path: join(evidence, t.name.slice(0, 5) + '-failure-' + i + '.png') })
            .catch(() => {})
        }
      assert.deepEqual(errors, [])
      assert.deepEqual(blocked, [])
      for (const dir of [home, homeForChrome])
        assert(!fs.existsSync(join(dir, 'ran')), '执行了文档示例')
    } finally {
      await context.close()
      await stop()
      fs.rmSync(base, { recursive: true, force: true })
    }
  })
  await launch()
  await context.route('**/*', (r) => {
    if (new URL(r.request().url()).origin === url) return r.continue()
    blocked.push('发现外部请求')
    return r.abort()
  })
  await context.addInitScript(() => {
    window.clip = []
    window.writes = []
    const store = Storage.prototype.setItem
    Storage.prototype.setItem = function (k, v) {
      window.writes.push([k, v])
      return store.call(this, k, v)
    }
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text) => {
          if (window.deny) throw new DOMException('disabled', 'NotAllowedError')
          window.clip.push(text)
        },
        readText: async () => window.clip.at(-1) || '',
      },
    })
    const exec = document.execCommand.bind(document)
    document.execCommand = (cmd, ...args) =>
      /^(copy|cut|paste)$/i.test(cmd) ? false : exec(cmd, ...args)
  })
  async function open(route = 'all') {
    const p = await context.newPage()
    p.setDefaultTimeout(5500)
    p.on('pageerror', (err) => errors.push(err.message))
    p.on('console', (line) => logs.push(line.text()))
    p.on('request', (req) => requests.push({ url: req.url(), body: req.postData() || '' }))
    await p.goto(url + '/#' + route)
    if (route === 'all') await role(p, '扫描本机 Skill').waitFor()
    if (route.startsWith('read/')) await reader(p).waitFor()
    return p
  }
  async function privacy(p, markers) {
    const persisted = await p.evaluate(async () =>
      JSON.stringify({
        localStorage,
        sessionStorage,
        writes: window.writes,
        url: location.href,
        history: history.state,
        cookies: document.cookie,
        db: await indexedDB.databases(),
        caches: await caches.keys(),
      }),
    )
    noLeak(persisted, markers)
    noLeak(JSON.stringify({ requests, logs, errors }), markers)
    for (const path of Object.keys(tree(root))) {
      const full = join(root, path)
      if (!/^(AGENTS|CLAUDE)\.md$/.test(path) && fs.lstatSync(full).isFile())
        noLeak(read(full), markers)
    }
  }
  async function raw(route, payload, origin = url) {
    return fetch(
      url + '/api/' + route,
      payload === undefined
        ? {}
        : {
            method: 'POST',
            headers: { origin, 'content-type': 'application/json' },
            body: JSON.stringify(payload),
          },
    )
  }
  async function api(route, payload) {
    const response = await raw(route, payload)
    const result = await response.json()
    assert(response.ok, route + ' ' + response.status + ' ' + (result.error || ''))
    return result
  }
  async function apply(payload) {
    const { token } = await api('assets/preview', payload)
    const { results } = await api('assets/commit', { token })
    assert(results.every((r) => ['trashed', 'restored', 'purged'].includes(r.status)))
    return results
  }
  const library = () => api('library')
  const notes = async () => (await library()).notes
  const note = async (path) => (await notes()).find((n) => n.path === path)
  const trash = async () => (await api('assets/trash', {})).items
  return {
    root,
    home,
    out,
    base,
    fixture,
    file,
    open,
    api,
    raw,
    apply,
    library,
    notes,
    note,
    trash,
    launch,
    privacy,
    requests,
  }
}

// 虚构数据与共用操作。复制和文件的期望值独立于产品实现。
const prompt = 'prompts/技术评审.md'
const rule = 'rules/项目/接口约定.md'
const background = 'contexts/项目/订单背景.md'
const source = 'inbox/source.md'
const skill = 'skills/demo/SKILL.md'
const promptText = '评审 {{变更}}。\n  列出依赖。'
const promptFile =
  '# 技术评审\n\n```text\n不能复制的提示词示例\n```\n\n## 可直接复制的提示词\n\n```\n' +
  promptText +
  '\n```\n'
const ruleText = '修改接口前先列出调用方。\n\n  ```ts\n  let sample = "{{参数}}"\n  ```\n'
const contextText = '订单服务使用事件通知。\n  - 状态变动\n  - 复核时效\n[关系图](./notes.md)'
const material = (title, text) =>
  '# ' +
  title +
  '\n\n## 复用文本\n\n````text\n' +
  text +
  '\n````\n\n## 备注\n不出现在组合中的说明\n'
const sourceText = '# 整理起点\n\n原文只在收件箱中。'
const six = {
  [prompt]: promptFile,
  [skill]: '---\nname: demo\ndescription: 虚构入口\n---\n# 演示能力\n\n旧版入口。',
  'sop/流程.md': '# 流程\n\n## 操作步骤\n\n1. 核对集成结果\n2. 记录结论',
  'cases/复盘.md': '# 复盘\n\n旧案例内容。',
  'tools/经验.md': '# 经验\n\n[原有链接](../cases/复盘.md)',
  'principles/原则.md': '# 原则\n\n旧原则内容。',
}
function seed(s, docs) {
  for (const [path, text] of Object.entries(docs)) s.fixture(path, text)
}
const three = {
  [rule]: material('接口约定', ruleText),
  [background]: material('订单背景', contextText),
  [prompt]: promptFile,
}
function configs(s) {
  s.fixture('AGENTS.md', '项目示例')
  s.fixture('CLAUDE.md', '另一项目示例')
  write(join(s.home, '.codex/AGENTS.md'), '用户示例一')
  write(join(s.home, '.claude/CLAUDE.md'), '用户示例二')
  return () => [tree(s.home), tree(join(s.root, 'AGENTS.md')), tree(join(s.root, 'CLAUDE.md'))]
}
async function editInWindow(page, path, text) {
  await entry(page, path).click()
  await click(reader(page), '编辑')
  await field(dialog(page), '正文').fill(text)
  await click(dialog(page), '保存')
  await closed(page)
}
async function removeInWindow(page, path) {
  await entry(page, path).click()
  await click(reader(page), '删除此资产')
  await click(dialog(page), '确认移入回收站')
  await visible(dialog(page), /已移入回收站/)
  await click(dialog(page), '完成')
  await closed(page)
}
async function restoreInWindow(page, path) {
  await click(page, '回收站')
  const row = dialog(page).locator('.review-item').filter({ hasText: path })
  await click(row, '恢复')
  await click(dialog(page), '确认恢复')
  await visible(dialog(page), /已恢复/)
  await click(dialog(page), '完成')
  await closed(page)
}

const second = 'contexts/项目/另一个目录/订单背景.md'
const secondText = '不能出现在最终预览中的背景 B'
const longTitle = '系统依赖'.repeat(30)
const extraDoc = 'contexts/技术/长文本.md'
const longCode = '```ts\n' + 'order.event.'.repeat(40) + 'received\n```'
const fullPath = 'contexts/项目/手写背景.md'
const fullText = '# 手写背景\n\n正文及备注均需确认\n\n```\n示例不能单独复制\n```\n'
const repeated = 'rules/专项/歧义规则.md'
const repeatedText = material('歧义规则', '候选甲') + '\n## 复用文本\n\n```\n候选乙\n```'
const empty = 'contexts/空白.md'
const noPrompt = 'prompts/仅全文.md'
const noPromptText = '# 仅全文\n\n请核对 {{材料}}'
const emptyRegion = 'contexts/空段.md'
const emptyRegionText = material('空段', '  \n ')

// 管理、导入与组合的浏览器控件
const kinds = [
  {
    key: 'rules',
    label: 'Agent 规则',
    body: '规则正文',
    groups: ['全局', '项目', '专项'],
    text: ruleText,
    path: rule,
    title: '接口约定',
  },
  {
    key: 'contexts',
    label: '上下文',
    body: '背景正文',
    groups: ['个人', '项目', '业务', '技术'],
    text: contextText,
    path: background,
    title: '订单背景',
  },
]
async function fillNew(p, k) {
  const d = dialog(p)
  await field(d, '标题').fill(k.title)
  const classification = field(d, '分类')
  const options = await classification.locator('option').allTextContents()
  for (const group of k.groups) assert(options.includes(group), '缺少分类 ' + group)
  await classification.selectOption('项目')
  await field(d, k.body).fill(k.text)
  if (k.key === 'rules') {
    await field(d, '适用范围').fill('仅用于本次接口复核')
    await field(d, '例外与核对条件').fill('跳过旧样例')
    await field(d, '场景').fill('软件研发, 日常办公')
    await field(d, '工具').fill('Codex')
    await field(d, '标签').fill('接口, Codex')
  } else {
    await field(d, '资料来源').fill('虚构的项目手册')
    assert.equal(await field(d, '最近核对时间').inputValue(), '')
  }
}
async function saveNew(p, k) {
  const d = dialog(p)
  assert((await d.innerText()).includes(k.path))
  await click(d, '源码')
  const expected = await d.locator('.proof pre').textContent()
  assert(expected.includes(k.text))
  await click(d, '保存')
  await visible(reader(p), k.path)
  return expected
}

const channel = 'material-import/'
const manual = {
  id: 'manual-1',
  type: 'contexts',
  group: '项目',
  name: '订单背景',
  body: contextText,
}
const personal = ['codex', 'claude']
const project = ['project-agents', 'project-claude']
async function invalid(s, route, payload, origin) {
  const reply = await s.raw(channel + route, payload, origin)
  assert(reply.status >= 400 && reply.status < 500, route + ' 应明确拒绝，实得 ' + reply.status)
  assert.equal(reply.headers.get('cache-control'), 'no-store')
  noLeak(await reply.text(), [
    s.base,
    '外部对照夹',
    '未授权示例',
    '用户示例一',
    '未核对正文',
    '项目示例',
  ])
}

const secret = 'FICTIONAL-SENSITIVE-997'
const instruction =
  '---\ntitle: 示例分类\n---\n\n<!-- playbook:v1 {"tags":["伪标签"]} -->\n\n<!-- playbook-status: 已验证 -->\n\n[收件箱原文](../../inbox/source.md)\n\n'
const fullRule = instruction + ruleText
const fullContext =
  contextText +
  '\n![引用](../../assets/check.png)\n![外部图片](https://example.invalid/check.png)\n\n  ````text\n  这仍是原文\n  ````\n'
const combined = (r = ruleText, c = contextText) =>
  '[Agent 规则] 接口约定\n' +
  r +
  '\n\n[上下文] 订单背景\n' +
  c +
  '\n\n[提示词] 技术评审\n' +
  promptText
const joined = combined()
const asFile = (name, body) => ({
  name,
  mimeType: 'text/markdown',
  buffer: Buffer.isBuffer(body) ? body : Buffer.from(body),
})
const scanPath = channel + 'scan'
const readPath = channel + 'read'
const requestsTo = (s, path) => s.requests.filter((x) => x.url.endsWith('/api/' + path))
async function pickFiles(p, files) {
  await click(p, '导入 Markdown')
  await dialog(p).locator('input[type=file]').setInputFiles(files)
}
async function dismiss(p) {
  await click(dialog(p), '关闭')
  await closed(p)
}

const importRow = (p, i) => dialog(p).locator('.material-item').nth(i)
const importBody = (p, i) => field(importRow(p, i), '拟保存正文')
const removeImport = (p, i) => click(importRow(p, i), '移除')
const importPreviewText = (p, i) => importRow(p, i).locator('pre').textContent()
const confirmImport = (p) => role(dialog(p), /^确认导入/)
const reviewScanned = (p) => click(dialog(p), /^核对所选/)
const scanLabels = {
  'project-agents': '当前项目 AGENTS.md',
  'project-claude': '当前项目 CLAUDE.md',
  codex: 'Codex 用户目录 ~/.codex/AGENTS.md',
  claude: 'Claude 用户目录 ~/.claude/CLAUDE.md',
}
const candidate = (p, id) => check(dialog(p), '收录 ' + scanLabels[id])
const scanPosition = (p, id) =>
  dialog(p).locator('.source-options input').nth(Object.keys(scanLabels).indexOf(id))
async function scanRules(p, sources = project) {
  await click(p, '扫描本机规则')
  for (const id of [...project, ...personal]) {
    const box = scanPosition(p, id)
    assert.equal(await box.isChecked(), project.includes(id), '扫描默认来源')
    await box.setChecked(sources.includes(id))
  }
  await click(dialog(p), '开始扫描')
  await candidate(p, sources[0]).waitFor()
  assert.equal(await dialog(p).locator('.rule-results input:checked').count(), 0)
  assert.equal(await dialog(p).locator('.rule-results input').count(), sources.length)
}
async function selectCandidate(p, id) {
  await candidate(p, id).click()
  await dialog(p)
    .getByRole('checkbox', { name: '收录 ' + scanLabels[id], checked: true })
    .waitFor()
}
async function fillImport(p, i, type, name, group, text) {
  const row = importRow(p, i)
  const kind = field(row, '类型')
  if (await kind.isDisabled()) assert.equal(await kind.inputValue(), type)
  else await kind.selectOption(type)
  await field(row, '名称').fill(name)
  await field(row, '分类').selectOption(group)
  await importBody(p, i).fill(text)
}
async function previewImport(p) {
  await click(dialog(p), /^预览入库/)
  await confirmImport(p).waitFor()
}
async function completeImport(p, path) {
  await confirmImport(p).click()
  await visible(dialog(p), '已收录 · ' + path)
  await click(dialog(p), '完成')
  await closed(p)
  await entry(p, path).waitFor()
}
async function importOne(p, file, body, type, name, group) {
  await pickFiles(p, asFile(file, body))
  await fillImport(p, 0, type, name, group, body)
  await previewImport(p)
  await completeImport(p, [type, group, name + '.md'].join('/'))
}

const optionFor = (p, path) =>
  dialog(p)
    .locator('.compose-matches label')
    .filter({ has: p.getByText(path, { exact: true }) })
    .getByRole('checkbox')
const chosenRows = (p) => dialog(p).locator('.chosen-items li, .material-item')
const chosenRow = (p, path) => chosenRows(p).filter({ has: p.getByText(path, { exact: true }) })
const selectionOrder = (p) => chosenRows(p).locator('.compose-label small').allTextContents()
const previewButton = (p) => role(dialog(p), '预览组合')
const previewBox = (p) => dialog(p).locator('pre[aria-label="复制预览"]')
const previewText = (p) => previewBox(p).textContent()
const ensurePreview = (p) => previewBox(p).waitFor()
const reorderButton = (p, path, action) => role(chosenRow(p, path), action)
const moveSelection = (p, path, action) => reorderButton(p, path, action).click()
const selectPath = (p, path) => optionFor(p, path).check()
async function chooseForComposition(p, paths) {
  await click(p, '组合使用')
  await field(dialog(p), '材料类型').waitFor()
  for (const path of paths) await selectPath(p, path)
  assert.deepEqual(await selectionOrder(p), paths)
}
async function expectEmpty(p) {
  await visible(dialog(p), '已选 0 项')
  assert(await previewButton(p).isDisabled())
  assert.equal(await role(dialog(p), '复制组合内容').count(), 0)
}
async function filterComposition(p, type, group = '', query = '') {
  const d = dialog(p)
  await field(d, '材料类型').selectOption(type)
  await field(d, '材料分类').selectOption(group)
  await field(d, '搜索材料').fill(query)
}
async function assertComposition(p, expected) {
  const count = (await selectionOrder(p)).length
  await previewButton(p).click()
  await ensurePreview(p)
  await visible(dialog(p), '组合预览 · ' + count + ' 项')
  await visible(dialog(p), /敏感信息、过期事实和互相矛盾的规则/)
  assert.equal(await previewText(p), expected)
  assert.equal(await dialog(p).locator('.copy-done').count(), 0)
}
async function assertStale(p, path) {
  await visible(chosenRow(p, path), /版本已变化|已移走或不可用/)
  assert.equal(await role(dialog(p), '复制组合内容').count(), 0)
  assert.equal(await previewBox(p).count(), 0)
  assert.deepEqual(await copies(p), [])
}
async function reviewChange(p, path) {
  const row = chosenRow(p, path)
  await click(row, '核对新版本')
  await row.locator('pre').waitFor()
  await click(row, '使用新版本')
}
async function requireReview(p, path) {
  if (await field(dialog(p), '材料类型').count()) await previewButton(p).click()
  const row = chosenRow(p, path)
  await visible(row, /正文为空|核对全文/)
  assert(await previewButton(p).isDisabled())
  assert.equal(await role(dialog(p), '复制组合内容').count(), 0)
}
async function acceptFull(p, path, expected) {
  const row = chosenRow(p, path)
  await visible(row, /管理信息与备注/)
  await click(row, '核对全文')
  assert.equal(await row.locator('pre').textContent(), expected)
  await click(row, '使用全文')
}
async function singlePreview(p, label, expected, full = false) {
  const d = dialog(p)
  await ensurePreview(p)
  await visible(d, full ? '完整 Markdown 源码' : '复用正文')
  if (label === '复制上下文') {
    const text = await d.innerText()
    for (const piece of ['个人', '内部', '过期'])
      assert(text.includes(piece), '缺少背景提醒 ' + piece)
  }
  if (full) await visible(d, /包含完整源码.*管理信息/)
  assert.equal(await previewText(p), expected)
  const previous = await copies(p)
  await click(d, full ? '复制全文' : label)
  await visible(d, '已复制')
  assert.deepEqual(await copies(p), [...previous, expected])
  await click(d, '完成')
  await closed(p)
}

// TC-01 至 TC-05 · 保存、查找、单项复制及回收
test('TC-01、TC-03 空库新建、保留名、搜索、收藏、历史与统计', async (t) => {
  const s = await sandbox(t),
    originals = configs(s),
    kept = originals()
  s.fixture(source, sourceText)
  const p = await s.open('home'),
    d = dialog(p)
  await visible(p, '从模板开始')
  const titles = (await p.locator('.start-here .tile b').allTextContents()).sort()
  assert.deepEqual(
    titles,
    ['提示词', 'SOP', 'Skills', '工具经验', '案例复盘', '通用原则', 'Agent 规则', '上下文'].sort(),
  )
  await click(p, '资产统计')
  await visible(d, /0 篇资产。收件箱的 1 条/)
  await click(d, '关闭')
  for (const k of kinds) {
    await click(p, '新建资产')
    await d.locator('.tile').filter({ hasText: k.label }).click()
    await fillNew(p, k)
    for (const name of ['aGeNts', 'AGENTS.OverRide', 'claUde', 'cLaude.LoCAL']) {
      await field(d, '标题').fill(name)
      await click(d, '保存')
      await visible(d, /生效配置|描述用途/)
      assert.equal(await field(d, k.body).inputValue(), k.text)
      assert(!fs.existsSync(join(s.root, k.key, '项目', name + '.md')))
    }
    await field(d, '标题').fill(k.title)
    const expected = await saveNew(p, k)
    assert.equal(s.file(k.path), expected)
    const n = await s.note(k.path)
    assert.equal(n.info.state, '待验证')
    assert.equal(n.reuse.snippet, k.text)
    assert(!expected.includes('{{title}}'))
    assert(expected.includes(k.key === 'rules' ? '跳过旧样例' : '虚构的项目手册'))
    if (k.key === 'rules') {
      await click(reader(p), '加入收藏')
      await role(reader(p), '取消收藏').waitFor()
    }
    await click(reader(p), '返回列表')
  }
  assert.equal((await s.notes()).length, 3)
  assert.deepEqual(originals(), kept)
  await click(p.locator('nav'), '资产库')
  await click(p, '查看统计')
  await visible(d, /2 篇资产。收件箱的 1 条/)
  await role(d, /Agent 规则\s*1/).waitFor()
  await role(d, /上下文\s*1/).waitFor()
  await shot(p, '03-eight-types')
  await click(d, '关闭')
  await field(p, '当前列表内搜索').fill('cODeX 调用方')
  for (const [facet, val] of [
    ['类型', 'Agent 规则'],
    ['分类', '项目'],
    ['场景', '软件研发'],
    ['场景', '日常办公'],
    ['标签', 'Codex'],
    ['工具', 'Codex'],
    ['状态', '待验证'],
  ]) {
    await field(p, facet + '筛选').selectOption(val)
  }
  assert.equal(await p.locator('.result-set .entry').count(), 1)
  await entry(p, rule).click()
  await visible(reader(p), rule)
  await click(p, '工作台')
  await entry(p.locator('.history'), rule).click()
  await visible(reader(p), rule)
  await click(reader(p), '返回列表')
  await entry(
    p.locator('section').filter({ has: p.getByRole('heading', { name: '常用资产' }) }),
    rule,
  ).click()
  await visible(reader(p), rule)
  await click(p, '工作台')
  await field(p, '搜索全部内容').fill('事件通知')
  await entry(p, background).click()
  await visible(reader(p), background)
  assert.equal(s.file(source), sourceText)
  assert.deepEqual(originals(), kept)
})
test('TC-02 收件箱整理、请求默认隐私、两类草稿与回链', async (t) => {
  const s = await sandbox(t)
  s.fixture(source, sourceText)
  const p = await s.open('templates'),
    d = dialog(p)
  for (const k of kinds) await p.locator('.tile').filter({ hasText: k.label }).waitFor()
  const begin = tree(s.base)
  for (const k of kinds) {
    const original = await s.open(address(source))
    const requestDialog = dialog(original)
    await click(reader(original), '交给 Codex 整理')
    await field(requestDialog, '目标类型').selectOption(k.key)
    const text = await field(requestDialog, '整理请求').inputValue()
    assert(text.includes(k.label) && text.includes(source))
    noLeak(text, ['原文只在收件箱', s.base])
    await click(requestDialog, '复制请求')
    await expectCopy(original, text)
    await click(requestDialog, '取消')
    await original.close()
  }
  assert.deepEqual(tree(s.base), begin)
  for (const k of kinds) {
    await click(p.locator('nav'), '收件箱')
    await click(p, '全部')
    await entry(p, source).click()
    await click(reader(p), '整理为…')
    await click(reader(p), k.label)
    await fillNew(p, k)
    await visible(d, '草稿已暂存')
    await p.reload()
    await click(p, '工作台')
    await p.locator('.draftList button').filter({ hasText: k.title }).click()
    assert.equal(await field(d, k.body).inputValue(), k.text)
    const expected = await saveNew(p, k)
    assert.equal(s.file(k.path), expected)
    assert.deepEqual((await s.note(k.path)).info.sources, [source])
    await click(reader(p), '收件箱原文')
    await visible(reader(p), '已整理')
    await visible(reader(p).locator('.linked-notes'), k.title)
    await click(reader(p), '返回列表')
  }
  assert.equal(s.file(source), sourceText)
  assert.deepEqual(await s.api('drafts'), [])
  const original = await s.open(address(source))
  assert.equal(await reader(original).locator('.linked-notes button').count(), 2)
  await shot(original, '02-backlinks')
  s.fixture(prompt, promptFile)
  const compose = await s.open()
  await chooseForComposition(compose, [rule, background, prompt])
  await assertComposition(compose, joined)
  const other = await s.open()
  await removeInWindow(other, rule)
  await restoreInWindow(other, rule)
  await click(dialog(compose), '复制组合内容')
  await assertStale(compose, rule)
  await reviewChange(compose, rule)
  await assertComposition(compose, joined)
  await click(dialog(compose), '复制组合内容')
  await expectCopy(compose, joined)
})

test('TC-02 模板中心手写全局规则与已知核对时间', async (t) => {
  const s = await sandbox(t),
    original = configs(s),
    before = original()
  for (const k of kinds) {
    const p = await s.open('templates'),
      d = dialog(p)
    await p.locator('.tile').filter({ hasText: k.label }).click()
    const raw = field(d, '正文')
    const template = await raw.inputValue()
    assert(template.includes('## 复用文本'))
    assert(template.includes(k.key === 'rules' ? '## 例外与核对条件' : '## 最近核对时间'))
    await field(d, '标题').fill(k.title)
    const group = k.key === 'rules' ? '全局' : '技术'
    await field(d, '分类').selectOption(group)
    const date = '2026-02-20'
    await raw.fill(
      template
        .replace('```text\n\n```', '```text\n模板样例\n```')
        .replace('## 最近核对时间', '## 最近核对时间\n\n' + date),
    )
    await click(d, '保存')
    const path = [k.key, group, k.title + '.md'].join('/')
    await visible(reader(p), path)
    if (k.key === 'contexts') await visible(reader(p), date)
    assert.equal((await s.note(path)).reuse.snippet, '模板样例')
    await p.close()
  }
  assert.deepEqual(original(), before)
})

test('TC-04 两类列表、详情、源码和剪贴板受限', async (t) => {
  const s = await sandbox(t)
  seed(s, three)
  const before = tree(s.base)
  const p = await s.open(),
    d = dialog(p)
  for (const k of kinds) {
    const label = k.key === 'rules' ? '复制规则' : '复制上下文'
    const value = await copies(p)
    await click(p, label + '「' + k.title + '」')
    await ensurePreview(p)
    assert.deepEqual(await copies(p), value)
    await singlePreview(p, label, k.text)
    await entry(p, k.path).click()
    await click(reader(p), label)
    await singlePreview(p, label, k.text)
    await click(reader(p), '源码')
    assert.equal(await reader(p).locator('pre.raw').textContent(), three[k.path])
    await click(reader(p), '复制完整源码')
    await singlePreview(p, label, three[k.path], true)
    await denied(p)
    const prev = await copies(p)
    await click(reader(p), label)
    await ensurePreview(p)
    await click(d, label)
    await visible(d, /请手动复制/)
    assert.equal(await field(d, '手动复制').inputValue(), k.text)
    assert.deepEqual(await copies(p), prev)
    await dismiss(p)
    await denied(p, false)
    await click(reader(p), '返回列表')
  }
  assert.deepEqual(tree(s.base), before)
})
test('TC-04 无明确复用区时只能核对全文或返回编辑', async (t) => {
  const s = await sandbox(t)
  const unclosed = 'rules/专项/未闭合.md'
  const raw = {
    [fullPath]: fullText,
    [repeated]: repeatedText,
    [unclosed]: '# 未闭合\n\n## 复用文本\n\n```\n存在片段',
  }
  seed(s, raw)
  const before = tree(s.base)
  for (const [path, txt] of Object.entries(raw)) {
    const p = await s.open(address(path)),
      d = dialog(p)
    const label = path === fullPath ? '复制上下文' : '复制规则'
    await visible(reader(p), /无法自动确定复用正文/)
    await click(reader(p), label)
    await role(d, '核对全文').waitFor()
    assert.deepEqual(await copies(p), [])
    assert(await role(d, '预览复制内容').isDisabled())
    await acceptFull(p, path, txt)
    await click(d, '预览复制内容')
    await singlePreview(p, label, txt, true)
    await click(reader(p), label)
    await click(d, '返回编辑')
    assert.equal(await field(d, '正文').inputValue(), txt)
    await p.close()
  }
  assert.deepEqual(tree(s.base), before)
})

test('TC-05 跨类型移走、回链状态、恢复和指定版本清除', async (t) => {
  const s = await sandbox(t)
  const originals = configs(s)
  const kept = originals()
  const links = 'cases/参考.md'
  const image = 'assets/shared.png'
  seed(s, {
    ...three,
    [source]: sourceText,
    [links]: '# 保留文档\n\n[评审约定](../rules/项目/接口约定.md)\n\n![共享](../assets/shared.png)',
    [image]: Buffer.from([0, 2, 4]),
    [rule]: three[rule] + '\n[收件箱原文](../../inbox/source.md)\n',
    [background]: three[background] + '\n[收件箱原文](../../inbox/source.md)\n',
  })
  await s.api('favorite', { path: rule, active: true })
  const draft = await s.api('drafts', {
    fields: {
      category: 'contexts',
      name: '尚未提交的背景',
      text: '我自己的备注',
      path: background,
    },
  })
  const original = await s.note(rule)
  const snapshots = () =>
    [links, image, source, '.playbook/drafts'].map((path) => tree(join(s.root, path)))
  const untouched = snapshots()
  const p = await s.open()
  await click(p, '批量选择')
  for (const title of ['接口约定', '订单背景', '技术评审'])
    await check(p, '选择「' + title + '」').check()
  await click(p, '删除所选')
  const d = dialog(p)
  await role(d, '确认移入回收站').waitFor()
  const preview = await d.innerText()
  for (const value of [rule, background, prompt, links, source, '尚未提交的背景'])
    assert(preview.includes(value), value)
  await shot(p, '05-preview')
  await click(d, '确认移入回收站')
  await role(d, '完成').waitFor()
  await click(d, '完成')
  await closed(p)
  assert.deepEqual((await s.library()).favorites, [])
  assert.deepEqual((await s.notes()).map((n) => n.path).sort(), [source, links].sort())
  assert.equal((await s.trash()).length, 3)
  const inbox = await s.open(address(source))
  await visible(reader(inbox), '待整理')
  await restoreInWindow(p, rule)
  const restored = await s.note(rule)
  assert.equal(restored.created, original.created)
  assert.equal(restored.content, original.content)
  assert.notEqual(restored.revision, original.revision)
  assert.deepEqual((await s.library()).favorites, [rule])
  await inbox.reload()
  await visible(reader(inbox), '已整理')
  await click(reader(inbox).locator('.linked-notes'), '接口约定')
  await visible(reader(inbox), rule)
  await removeInWindow(p, rule)
  const replacement = '同一路径的新版本'
  await importOne(p, '重建.md', replacement, 'rules', '接口约定', '项目')
  const recreated = tree(join(s.root, rule))
  const id = (await s.trash()).find((n) => n.path === rule).id
  await click(p, '回收站')
  const old = d.locator('.review-item').filter({ hasText: rule })
  await visible(old, /原路径已被占用/)
  assert(await role(old, '恢复').isDisabled())
  await click(old, '彻底删除')
  await visible(d, /工作台将无法恢复此版本/)
  assert((await s.trash()).some((i) => i.id === id))
  await click(d, '确认彻底删除')
  await visible(d, /已彻底删除/)
  assert.equal((await s.trash()).length, 2)
  assert(!(await s.trash()).some((i) => i.id === id))
  assert.deepEqual(tree(join(s.root, rule)), recreated)
  assert(s.file(rule).includes(replacement))
  assert.equal((await s.api('drafts/' + draft.id)).fields.text, '我自己的备注')
  assert.deepEqual(snapshots(), untouched)
  assert.deepEqual(originals(), kept)
})

for (const operation of ['修改', '原样恢复'])
  test('TC-05 另一窗口' + operation + '后旧编辑输入仍可保存为草稿', async (t) => {
    const s = await sandbox(t)
    seed(s, three)
    const editor = await s.open(address(rule)),
      other = await s.open()
    await click(reader(editor), '编辑')
    const d = dialog(editor),
      mine = three[rule] + '\n这是我的输入'
    await field(d, '正文').fill(mine)
    await visible(d, '草稿已暂存')
    if (operation === '原样恢复') {
      await removeInWindow(other, rule)
      await restoreInWindow(other, rule)
    } else await editInWindow(other, rule, three[rule] + '\n第二窗口更新。')
    const saved = tree(join(s.root, rule))
    assert(s.file(rule).endsWith(operation === '原样恢复' ? three[rule] : '第二窗口更新。'))
    await editor.evaluate(() => dispatchEvent(new Event('focus')))
    await click(d, '保存')
    await visible(d, /版本冲突|文件已被修改|已被外部修改/)
    assert.equal(await field(d, '正文').inputValue(), mine)
    await click(d, '复制草稿')
    await expectCopy(editor, mine)
    await shot(editor, '05-' + operation)
    assert.deepEqual(tree(join(s.root, rule)), saved)
  })

// TC-06 至 TC-10 · 扫描、导入、脱敏与确认
async function verifyEditableSize(s) {
  const limit = 4 * 1024 * 1024
  const path = 'contexts/项目/稿.md'
  const asItems = (body) => [
    { id: randomUUID(), name: '稿', type: 'contexts', group: '项目', body },
  ]
  const bytes = (value) => Buffer.byteLength(JSON.stringify(value))
  const before = tree(s.base)
  // Long fences expand the Markdown. Near the limit, the draft or save envelope itself can be too large.
  for (const body of ['`'.repeat(1450000), ...[218, 280, 320].map((n) => 'a'.repeat(limit - n))]) {
    const items = asItems(body)
    assert(bytes({ items, token: randomUUID() }) < limit)
    const response = await s.raw(channel + 'preview', { items })
    const result = await response.json()
    assert.equal(response.status, 413, '未拦截不可再次编辑的材料，正文长度 ' + body.length)
    assert(!result.token)
    assert.match(result.error, /4 MiB/)
    assert.deepEqual(tree(s.base), before)
  }
  const body = 'a'.repeat(limit - 1024)
  const items = asItems(body)
  const plan = await s.api(channel + 'preview', { items })
  assert(plan.token)
  const done = await s.api(channel + 'commit', { items, token: plan.token })
  assert.equal(done.results[0].status, 'created')
  const n = await s.note(path)
  assert.equal(sha(n.content), sha(plan.items[0].content))
  assert.equal(sha(n.reuse.snippet), sha(body))
  const fields = {
    category: 'contexts',
    name: '稿',
    path,
    base: n.revision,
    text: n.content,
    folder: '项目',
    slug: '项目',
  }
  const first = await s.api('drafts', { fields })
  const draft = await s.api('drafts', { ...first, fields })
  const save = { path, content: n.content, revision: n.revision, draft }
  await s.api('save', save)
  assert.equal(sha(s.file(path)), sha(n.content))
  assert.deepEqual(await s.api('drafts'), [])
  console.log(
    'TC-06 大文件首次暂存、续存和保存字节数',
    bytes({ fields }),
    bytes({ ...first, fields }),
    bytes(save),
  )
}
test('TC-06 非法文本、取消与 4 MiB 导入及继续编辑边界', async (t) => {
  const s = await sandbox(t)
  seed(s, { [prompt]: promptFile, [source]: sourceText })
  await s.api('favorite', { path: prompt, active: true })
  const before = tree(s.base)
  const p = await s.open(),
    d = dialog(p)
  const cases = [
    ['笔记.txt', '普通文件', /Markdown|\.md/],
    ['空白.md', ' \t\r\n', /正文为空|空白/],
    ['二进制.md', Buffer.from([65, 0, 66]), /二进制/],
    ['编码.md', Buffer.from([65, 0xc0, 0xaf]), /UTF-8/],
    ['过长.md', Buffer.alloc(4 * 1024 * 1024 + 1, 65), /4 MiB|过大/],
  ]
  for (const [name, body, error] of cases) {
    await pickFiles(p, asFile(name, body))
    await visible(d, error)
    assert.equal(
      await d
        .locator('button:enabled')
        .filter({ hasText: /确认导入/ })
        .count(),
      0,
    )
    await dismiss(p)
  }
  await pickFiles(p, [])
  assert.equal(await d.locator('textarea').count(), 0)
  await dismiss(p)
  assert.deepEqual(tree(s.base), before)
  assert.equal(requestsTo(s, channel + 'commit').length, 0)
  await verifyEditableSize(s)
})
test('TC-06、TC-08 手选、修改、预览、取消和重新打开均无原文残留', async (t) => {
  const s = await sandbox(t)
  seed(s, { [source]: sourceText, [prompt]: promptFile })
  await s.api('favorite', { path: prompt, active: true })
  const path = join(s.out, '待整理.md')
  write(path, secret + '\n' + fullContext)
  const before = tree(s.base)
  const p = await s.open(),
    d = dialog(p)
  await pickFiles(p, path)
  await fillImport(p, 0, 'contexts', '核对副本', '项目', fullContext)
  await visible(d, /Git/)
  await visible(d, /相对链接|附件|本地图片/)
  await visible(d, /个人信息|密钥/)
  await visible(d, /内部资料/)
  await previewImport(p)
  await visible(d, 'contexts/项目/核对副本.md')
  noLeak(await d.innerText(), [secret, s.base])
  await new Promise((resolve) => setTimeout(resolve, 1400))
  await s.privacy(p, [secret])
  assert.deepEqual(tree(s.base), before)
  await dismiss(p)
  await p.reload()
  await click(p, '导入 Markdown')
  assert.equal(await d.locator('textarea').count(), 0)
  noLeak(await d.innerText(), [secret, '核对副本', '待整理.md'])
  assert.deepEqual(tree(s.base), before)
  await s.privacy(p, [secret])
  assert.equal(requestsTo(s, channel + 'commit').length, 0)
})
test('TC-08、TC-09、TC-13、TC-14 扫描脱敏与手选背景合并后逐字复制', async (t) => {
  const s = await sandbox(t)
  const keep = configs(s)
  const cleaned = fullRule + '\n```sh\ntouch "$HOME/ran"\n```\n'
  s.fixture('AGENTS.md', secret + '\n' + cleaned)
  const before = keep()
  seed(s, {
    [source]: sourceText,
    [prompt]: promptFile,
    'assets/check.png': Buffer.from([0, 1, 2]),
  })
  const untouched = () =>
    [prompt, source, 'assets/check.png'].map((path) => tree(join(s.root, path)))
  const protectedFiles = untouched()
  const p = await s.open(),
    d = dialog(p)
  await scanRules(p, ['project-agents', 'project-claude', 'codex'])
  await selectCandidate(p, 'project-agents')
  await selectCandidate(p, 'project-claude')
  await reviewScanned(p)
  assert.equal(await importBody(p, 0).inputValue(), secret + '\n' + cleaned)
  await fillImport(p, 0, 'rules', '接口约定', '项目', cleaned)
  await previewImport(p)
  await removeImport(p, 1)
  await previewImport(p)
  const predicted = await importPreviewText(p, 0)
  noLeak(predicted, [secret, '另一项目示例', '用户示例一'])
  assert(predicted.includes(cleaned))
  assert.equal((await s.notes()).length, 2)
  await shot(p, '08-redacted')
  await completeImport(p, rule)
  assert.equal(s.file(rule), predicted)
  assert.equal((await s.notes()).length, 3)
  assert.deepEqual((await s.note(rule)).info.sources, [])
  assert.deepEqual((await s.note(rule)).info.tags, [])
  assert.equal((await s.note(rule)).info.state, '待验证')
  assert.equal((await s.note(rule)).reuse.snippet, cleaned)
  const local = join(s.out, '项目说明.md')
  write(local, secret + '\n' + fullContext)
  await pickFiles(p, local)
  assert.equal(await importBody(p, 0).inputValue(), secret + '\n' + fullContext)
  await fillImport(p, 0, 'contexts', '订单背景', '项目', fullContext)
  await previewImport(p)
  const body = await importPreviewText(p, 0)
  assert(body.includes(fullContext))
  write(local, '手选后外部程序修改的文件')
  const external = tree(s.out)
  await completeImport(p, background)
  assert.equal(s.file(background), body)
  assert.equal((await s.note(background)).reuse.snippet, fullContext)
  assert.deepEqual(tree(s.out), external)
  assert.equal((await s.notes()).length, 4)
  assert.equal((await s.api('drafts')).length, 0)
  await s.privacy(p, [secret])
  await field(p, '当前列表内搜索').fill('调用方')
  await entry(p, rule).click()
  await visible(reader(p), rule)
  await click(reader(p), '返回列表')
  await field(p, '当前列表内搜索').fill('')
  const prior = tree(s.base)
  await chooseForComposition(p, [prompt, background, rule])
  await moveSelection(p, rule, '上移')
  await moveSelection(p, rule, '上移')
  await moveSelection(p, background, '上移')
  const expected = combined(cleaned, fullContext)
  await assertComposition(p, expected)
  assert.deepEqual(await copies(p), [])
  await click(d, '复制组合内容')
  await expectCopy(p, expected)
  assert.deepEqual(await copies(p), [expected])
  assert.deepEqual(tree(s.base), prior)
  assert.deepEqual(keep(), before)
  assert.deepEqual(untouched(), protectedFiles)
  assert(!s.requests.some((r) => r.url.includes('/api/image')))
  await s.privacy(p, [secret])
})

test('TC-06、TC-08、TC-09 触屏脱敏、回车重复确认与原始 CRLF 文本', async (t) => {
  const s = await sandbox(t, true)
  const p = await s.open(),
    d = dialog(p)
  const clean = '  背景包括 {{订单}}\r\n\r\n\t- 两层缩进  \r\n```ts\r\n  const id = 17\r\n```\r\n'
  const original = secret + '\r\n' + clean
  const input = join(s.out, '订单背景.md')
  write(input, original)
  const sourceBefore = tree(s.out)
  await role(p, '导入 Markdown').tap()
  await field(d, '选择 Markdown 文件').setInputFiles(input)
  await visible(d, '订单背景.md')
  await importBody(p, 0).fill(clean.replaceAll('\r\n', '\n'))
  await shot(p, '08-touch-edit')
  await role(d, /预览入库/).tap()
  await confirmImport(p).waitFor()
  const target = await importPreviewText(p, 0)
  assert(target.includes(clean))
  noLeak(target, [secret])
  await shot(p, '08-touch-review')
  let resume
  const paused = new Promise((resolve) => {
    resume = resolve
  })
  const gate = '**/api/material-import/commit'
  await p.route(gate, async (r) => {
    await paused
    await r.continue()
  })
  const arrival = p.waitForRequest((r) => r.url().endsWith('/' + channel + 'commit'))
  const confirm = confirmImport(p)
  const buttonBounds = await confirm.boundingBox()
  assert(buttonBounds)
  try {
    await confirm.tap()
    await arrival
    assert(await confirm.isDisabled())
    await p.keyboard.press('Enter')
    await p.touchscreen.tap(
      buttonBounds.x + buttonBounds.width / 2,
      buttonBounds.y + buttonBounds.height / 2,
    )
    assert(await role(d, '关闭').isDisabled())
    assert.equal((await s.notes()).length, 0)
  } finally {
    resume()
  }
  await visible(d, '已收录 · ' + background)
  assert.equal(requestsTo(s, channel + 'commit').length, 1)
  assert.equal(s.file(background), target)
  assert.deepEqual(tree(s.out), sourceBefore)
  await role(d, '打开资产').tap()
  await visible(reader(p), background)
  await role(reader(p), '复制上下文').tap()
  await singlePreview(p, '复制上下文', clean)
  await s.privacy(p, [secret])
})

test('TC-07 主动扫描、同名来源、切换范围及重新扫描撤销旧选择', async (t) => {
  const s = await sandbox(t)
  configs(s)
  seed(s, { ...three, 'nested/AGENTS.md': '子目录内容', 'rules/项目/库内规则.md': '库内副本内容' })
  const before = tree(s.base)
  const p = await s.open(),
    d = dialog(p)
  await p.reload()
  await entry(p, rule).click()
  await visible(reader(p), rule)
  const another = await s.open()
  await another.bringToFront()
  await p.bringToFront()
  await p.evaluate(() => dispatchEvent(new Event('focus')))
  await click(reader(p), '返回列表')
  assert.equal(requestsTo(s, scanPath).length, 0)
  const pending = p.waitForResponse((r) => r.url().endsWith('/' + scanPath))
  await scanRules(p)
  assert.equal(requestsTo(s, readPath).length, 0)
  const reply = await (await pending).json()
  assert.deepEqual(
    reply.candidates.map((x) => x.id),
    project,
  )
  noLeak(JSON.stringify(reply), [
    s.base,
    '子目录内容',
    '库内副本内容',
    '用户示例',
    '项目示例',
    '.codex',
    '.claude',
  ])
  assert.deepEqual(
    reply.candidates.map((x) => x.size),
    ['项目示例', '另一项目示例'].map((x) => Buffer.byteLength(x)),
  )
  await selectCandidate(p, project[0])
  await scanPosition(p, 'codex').check()
  assert.equal(await d.locator('.rule-results').count(), 0)
  assert(await role(d, /核对所选（0）/).isDisabled())
  await click(d, '开始扫描')
  await candidate(p, 'codex').waitFor()
  assert.equal(await d.locator('.rule-results input:checked').count(), 0)
  assert.equal(await d.locator('.rule-results input').count(), 3)
  for (const [id, raw] of [
    ['project-agents', '项目示例'],
    ['codex', '用户示例一'],
  ]) {
    const row = d.locator('.material-line').filter({ has: check(p, '收录 ' + scanLabels[id]) })
    await visible(row, /可读/)
    assert((await row.innerText()).includes(String(Buffer.byteLength(raw))))
    await click(row, '查看原文')
    await visible(d.locator('.rule-results'), raw)
    await selectCandidate(p, id)
  }
  await shot(p, '07-same-name')
  await click(d, '重新扫描')
  await candidate(p, 'codex').waitFor()
  assert.equal(await d.locator('.rule-results input:checked').count(), 0)
  await selectCandidate(p, project[0])
  await reviewScanned(p)
  const waitForPlan = p.waitForResponse((r) => r.url().endsWith('/' + channel + 'preview'))
  await previewImport(p)
  const plan = await waitForPlan
  const token = (await plan.json()).token
  const items = plan.request().postDataJSON().items
  const cancelled = p.waitForResponse(
    (r) => r.url().endsWith('/' + channel + 'cancel') && r.request().postDataJSON().token === token,
  )
  await click(d, '返回修改')
  await click(d, '重新选择')
  await cancelled
  await invalid(s, 'commit', { token, items })
  await dismiss(p)
  await scanRules(p, ['claude'])
  await selectCandidate(p, 'claude')
  await reviewScanned(p)
  assert.equal(await importBody(p, 0).inputValue(), '用户示例二')
  assert(await field(importRow(p, 0), '类型').isDisabled())
  await removeImport(p, 0)
  assert(await role(d, /预览入库（0）/).isDisabled())
  await dismiss(p)
  assert.deepEqual(tree(s.base), before)
})

test('TC-09 批内重名、目标抢占与失败项改名重试', async (t) => {
  const s = await sandbox(t)
  const p = await s.open(),
    d = dialog(p)
  await pickFiles(p, [asFile('A.md', '第一份'), asFile('B.md', '第二份')])
  await fillImport(p, 0, 'contexts', 'AGENTS', '项目', '第一份')
  await visible(d, /描述用途/)
  assert(await role(d, /预览入库/).isDisabled())
  await fillImport(p, 0, 'contexts', '订单背景', '项目', ' \n')
  assert(await role(d, /预览入库/).isDisabled())
  await fillImport(p, 0, 'contexts', '订单背景', '项目', '第一份')
  await fillImport(p, 1, 'contexts', '订单背景', '项目', '第二份')
  await previewImport(p)
  await visible(d, /重名/)
  assert(await confirmImport(p).isDisabled())
  assert.equal((await s.notes()).length, 0)
  await click(d, '返回修改')
  await field(importRow(p, 1), '名称').fill('另一份')
  await previewImport(p)
  const other = await s.open(),
    occupied = 'contexts/项目/另一份.md'
  await importOne(other, '抢占.md', '另一窗口先保存', 'contexts', '另一份', '项目')
  const occupiedBefore = tree(join(s.root, occupied))
  const sent = p.waitForRequest((r) => r.url().endsWith('/' + channel + 'commit'))
  await confirmImport(p).click()
  const payload = (await sent).postDataJSON()
  await visible(d, /成功 1 项 · 待处理 1 项/)
  await visible(d, '已收录 · ' + background)
  await visible(d, '冲突 · ' + occupied)
  await shot(p, '09-conflict')
  const successBefore = tree(join(s.root, background))
  await invalid(s, 'commit', payload)
  await click(d, '重新核对失败项')
  assert.equal(await d.locator('.material-item').count(), 1)
  assert.equal(await importBody(p, 0).inputValue(), '第二份')
  await previewImport(p)
  await visible(d, occupied)
  assert(await confirmImport(p).isDisabled())
  await click(d, '返回修改')
  await field(importRow(p, 0), '名称').fill('重试')
  await previewImport(p)
  await completeImport(p, 'contexts/项目/重试.md')
  assert.deepEqual(tree(join(s.root, background)), successBefore)
  assert.deepEqual(tree(join(s.root, occupied)), occupiedBefore)
  assert.deepEqual(
    (await s.notes()).map((n) => n.reuse.snippet).sort(),
    ['第一份', '第二份', '另一窗口先保存'].sort(),
  )
})

test('TC-09 来源改变后保留已脱敏输入，核对新版后只重试该项', async (t) => {
  const s = await sandbox(t)
  configs(s)
  const p = await s.open(),
    d = dialog(p)
  await scanRules(p)
  for (const id of project) await selectCandidate(p, id)
  await reviewScanned(p)
  await fillImport(p, 0, 'rules', '接口约定', '项目', ruleText)
  await fillImport(p, 1, 'rules', '补充条件', '专项', '只保留这一行')
  await previewImport(p)
  s.fixture('CLAUDE.md', '新版来源 ' + secret)
  await confirmImport(p).click()
  await visible(d, /成功 1 项 · 待处理 1 项/)
  await visible(d, /来源.*重新读取/)
  assert.equal((await s.notes()).length, 1)
  const kept = tree(join(s.root, rule))
  await click(d, '重新核对失败项')
  assert.equal(await importBody(p, 0).inputValue(), '只保留这一行')
  await click(d, '重新读取来源')
  await visible(d, '新版来源 ' + secret)
  assert(await role(d, /预览入库/).isDisabled())
  await click(d, '保留脱敏修改')
  await previewImport(p)
  noLeak(await d.innerText(), [secret])
  const path = 'rules/专项/补充条件.md'
  await completeImport(p, path)
  assert.equal((await s.note(path)).reuse.snippet, '只保留这一行')
  assert.deepEqual(tree(join(s.root, rule)), kept)
  await s.privacy(p, [secret])
})

test('TC-07、TC-08 来源不可读时仍能核对其他项，关闭后无敏感残留', async (t) => {
  const s = await sandbox(t, true)
  s.fixture('AGENTS.md', secret + '\n材料示例')
  const bad = join(s.home, '.codex', 'AGENTS.md')
  write(bad, '不可读')
  fs.chmodSync(bad, 0o000)
  try {
    const p = await s.open(),
      d = dialog(p)
    await scanRules(p, [...project, 'codex'])
    await visible(d, /未找到文件/)
    await visible(d, /没有读取权限/)
    assert(await candidate(p, 'codex').isDisabled())
    assert(await candidate(p, project[1]).isDisabled())
    await selectCandidate(p, project[0])
    await reviewScanned(p)
    assert.equal(await importBody(p, 0).inputValue(), secret + '\n材料示例')
    await importBody(p, 0).fill('只留公开内容')
    await shot(p, '07-touch-source')
    await previewImport(p)
    await dismiss(p)
    await scanRules(p)
    assert.equal(await d.locator('.rule-results input:checked').count(), 0)
    noLeak(await d.innerText(), [secret, '只留公开内容'])
    await s.privacy(p, [secret])
    assert.deepEqual(await s.api('drafts'), [])
    assert.deepEqual(await s.notes(), [])
    assert.equal(s.file('AGENTS.md'), secret + '\n材料示例')
  } finally {
    fs.chmodSync(bad, 0o600)
  }
})

test('TC-10 异源、越界、改动与跨操作确认均不落盘', async (t) => {
  const s = await sandbox(t)
  configs(s)
  seed(s, six)
  const external = join(s.out, '外部对照夹', 'AGENTS.md')
  write(external, '未授权示例')
  const items = [manual, { ...manual, id: 'manual-2', name: '第二项', body: '未核对正文' }]
  const before = tree(s.base)
  const preview = async () => {
    const reply = await s.api(channel + 'preview', { items })
    assert(reply.token)
    return reply.token
  }
  await invalid(s, 'scan', { sources: project }, 'http://example.invalid')
  const { scan } = await s.api(channel + 'scan', { sources: project })
  for (const unknown of [
    external,
    '../external/外部对照夹/AGENTS.md',
    'missing-source',
    'codex',
    'claude',
  ]) {
    await invalid(s, 'read', { scan, id: unknown })
    if (!personal.includes(unknown)) await invalid(s, 'scan', { sources: [unknown] })
  }
  await invalid(s, 'read', { scan, id: project[0], path: external })
  for (const item of [
    { name: '../B' },
    { name: 'x\n# 伪装' },
    { type: 'skills' },
    { group: '../rules' },
    { name: 'cLaUdE.local' },
    { path: external },
    { body: ' \t\n' },
  ]) {
    await invalid(s, 'preview', { items: [{ ...manual, ...item }] })
  }
  for (const change of [
    [{ ...manual, body: '更改正文' }, items[1]],
    [{ ...manual, name: '替换名称' }, items[1]],
    [{ ...manual, type: 'rules' }, items[1]],
    [{ ...manual, group: '个人' }, items[1]],
    items.slice(1),
    items.toReversed(),
    [],
  ]) {
    const token = await preview()
    await invalid(s, 'commit', { token, items: change })
    await invalid(s, 'commit', { token, items })
  }
  const token = await preview()
  await s.api(channel + 'cancel', { token })
  await invalid(s, 'commit', { token, items })
  const trashPlan = await s.api('assets/preview', { action: 'trash', paths: [prompt] })
  const skillPlan = await s.api('skill-sync/preview', {
    direction: 'export',
    target: 'codex',
    items: [{ root: 'library', name: 'demo' }],
  })
  for (const key of [scan, trashPlan.token, skillPlan.token])
    await invalid(s, 'commit', { token: key, items })
  const expired = await preview()
  const now = Date.now
  try {
    Date.now = () => now() + 11 * 60 * 1000
    await invalid(s, 'commit', { token: expired, items })
  } finally {
    Date.now = now
  }
  const previous = await preview()
  await s.launch()
  await invalid(s, 'commit', { token: previous, items })
  assert.deepEqual(tree(s.base), before)
  const valid = await preview()
  const result = await s.api(channel + 'commit', { token: valid, items })
  assert.deepEqual(
    result.results.map((i) => i.status),
    ['created', 'created'],
  )
  const saved = tree(s.base)
  await invalid(s, 'commit', { token: valid, items })
  assert.deepEqual(tree(s.base), saved)
  assert.equal((await s.note(background)).reuse.snippet, contextText)
})

test('TC-07、TC-10 逐个隔离不可用来源和链接目标', async (t) => {
  const s = await sandbox(t)
  s.fixture('CLAUDE.md', '可用文件')
  const outside = join(s.out, 'AGENTS.md'),
    path = join(s.root, 'AGENTS.md')
  write(outside, '未授权示例')
  const untouched = tree(s.out)
  const checkSources = async (first, third = 'missing') => {
    const before = tree(s.base)
    const scan = await s.api(channel + 'scan', { sources: [...project, ...personal] })
    assert.deepEqual(
      scan.candidates.map((x) => x.status),
      [first, 'ready', third, 'missing'],
    )
    noLeak(JSON.stringify(scan), ['可用文件', '未授权示例', s.base])
    for (const id of [project[0], ...personal]) await invalid(s, 'read', { scan: scan.scan, id })
    const usable = await s.api(channel + 'read', { scan: scan.scan, id: project[1] })
    assert.equal(usable.body, '可用文件')
    assert.deepEqual(tree(s.base), before)
  }
  await checkSources('missing')
  fs.symlinkSync(s.out, join(s.home, '.codex'))
  fs.symlinkSync(outside, path)
  await checkSources('unsupported', 'unsupported')
  fs.unlinkSync(path)
  fs.unlinkSync(join(s.home, '.codex'))
  fs.linkSync(outside, path)
  await checkSources('unsupported')
  fs.unlinkSync(path)
  mkdir(path)
  await checkSources('unsupported')
  fs.rmdirSync(path)
  write(path, '无权限文件')
  fs.chmodSync(path, 0)
  try {
    const scan = await s.api(channel + 'scan', { sources: project })
    assert.deepEqual(
      scan.candidates.map((x) => x.status),
      ['denied', 'ready'],
    )
  } finally {
    fs.chmodSync(path, 0o600)
  }
  fs.symlinkSync(s.out, join(s.root, 'contexts'))
  const before = tree(s.base)
  const preview = await s.api(channel + 'preview', { items: [manual] })
  assert(!preview.token && preview.items[0].error)
  noLeak(JSON.stringify(preview), [s.base, '未授权示例'])
  assert.deepEqual(tree(s.base), before)
  assert.deepEqual(tree(s.out), untouched)
})

test('TC-09 源快照更改、原样替换、删除或链接化后旧核对均失效', async (t) => {
  const s = await sandbox(t)
  const path = join(s.root, 'AGENTS.md'),
    outside = join(s.out, 'new-rule.md')
  write(outside, '未授权示例')
  for (const action of ['更改', '替换', '删除', '链接']) {
    s.fixture('AGENTS.md', '初始文字')
    const id = project[0]
    const { scan } = await s.api(channel + 'scan', { sources: [id] })
    const { source } = await s.api(channel + 'read', { scan, id })
    const items = [{ ...manual, type: 'rules', id, source, body: '已脱敏', name: '接口约定' }]
    const { token } = await s.api(channel + 'preview', { items })
    assert(token)
    if (action === '更改') write(path, '另一版本')
    if (action === '替换') {
      write(join(s.root, 'next.md'), '初始文字')
      fs.renameSync(join(s.root, 'next.md'), path)
    }
    if (action === '删除' || action === '链接') fs.unlinkSync(path)
    if (action === '链接') fs.symlinkSync(outside, path)
    const before = tree(s.base)
    const { results } = await s.api(channel + 'commit', { token, items })
    assert.equal(results[0].status, 'conflict')
    assert.match(results[0].error, /来源.*重新/)
    noLeak(JSON.stringify(results), [s.base, '未授权示例', '已脱敏', '初始文字'])
    assert.deepEqual(tree(s.base), before)
    if (action !== '删除') fs.unlinkSync(path)
  }
})

// TC-11 至 TC-15 · 临时选择、全文授权与版本复核
test('TC-11 跨筛选、同名与删除、同步的选择隔离', async (t) => {
  const s = await sandbox(t)
  seed(s, {
    ...six,
    ...three,
    [source]: sourceText,
    [second]: material('订单背景', secondText),
    'rules/移走.md': '# 移走的内容',
  })
  await s.apply({ action: 'trash', paths: ['rules/移走.md'] })
  await s.api('drafts', { fields: { category: 'rules', name: '草稿条目', text: '未发布' } })
  s.fixture('AGENTS.md', '未收录的扫描来源')
  const before = tree(s.base)
  const p = await s.open(),
    d = dialog(p)
  await click(p, '批量选择')
  await check(p, '选择「技术评审」').check()
  await click(p, '退出选择')
  await click(p, '同步到 Codex')
  await check(d, /选择 demo/).check()
  await dismiss(p)
  await chooseForComposition(p, [])
  assert.deepEqual(await selectionOrder(p), [])
  await expectEmpty(p)
  assert.equal(await d.getByRole('checkbox').count(), 4)
  noLeak(await d.innerText(), [
    '草稿条目',
    '移走的内容',
    '未收录的扫描来源',
    '旧案例内容',
    '旧原则内容',
    '演示能力',
    '整理起点',
  ])
  await selectPath(p, rule)
  await filterComposition(p, 'contexts', '项目')
  await selectPath(p, background)
  await selectPath(p, second)
  await filterComposition(p, 'prompts', '', '技术评审')
  await selectPath(p, prompt)
  assert.deepEqual(await selectionOrder(p), [rule, background, second, prompt])
  await shot(p, '11-selection')
  await moveSelection(p, second, '移除')
  assert.deepEqual(await selectionOrder(p), [rule, background, prompt])
  await filterComposition(p, 'rules')
  assert(await optionFor(p, rule).isChecked())
  await filterComposition(p, '')
  assert.deepEqual(await selectionOrder(p), [rule, background, prompt])
  await dismiss(p)
  await click(p, '批量选择')
  assert.equal(await p.locator('input:checked').count(), 0)
  await click(p, '退出选择')
  await click(p, '同步到 Codex')
  assert(!(await check(d, /选择 demo/).isChecked()))
  await dismiss(p)
  assert.deepEqual(tree(s.base), before)
})
test('TC-11 仅两份背景、单项和空清单', async (t) => {
  const s = await sandbox(t)
  seed(s, { ...three, [second]: material('订单背景', secondText) })
  const p = await s.open()
  await chooseForComposition(p, [background, second])
  const first = '[上下文] 订单背景\n' + contextText
  await assertComposition(p, first + '\n\n[上下文] 订单背景\n' + secondText)
  await click(dialog(p), '返回调整')
  await moveSelection(p, second, '移除')
  await assertComposition(p, first)
  await click(dialog(p), '返回调整')
  await moveSelection(p, background, '移除')
  await expectEmpty(p)
  assert.deepEqual(await copies(p), [])
})

for (const mobile of [false, true])
  test('TC-12 按钮排序与焦点 · ' + (mobile ? '375 触屏' : '键盘'), async (t) => {
    const s = await sandbox(t, mobile)
    seed(s, { ...three, [extraDoc]: material(longTitle, longCode) })
    const p = await s.open(),
      d = dialog(p)
    const mode = mobile ? 'touch' : 'keyboard'
    const press = async (el, key = 'Enter') => {
      if (mobile) return el.tap()
      // Follow real focus order, including disabled controls and dialog boundaries.
      await el.waitFor()
      for (let i = 0; i < 100 && !(await el.evaluate((e) => document.activeElement === e)); i++)
        await p.keyboard.press('Tab')
      assert(
        await el.evaluate((e) => document.activeElement === e && e.tabIndex >= 0),
        'Tab 不可达 ' + (await el.innerText()),
      )
      await p.keyboard.press(key)
    }
    const trigger = role(p, '组合使用')
    await press(trigger)
    for (const path of [prompt, background, rule, extraDoc])
      await press(optionFor(p, path), 'Space')
    assert.deepEqual(await selectionOrder(p), [prompt, background, rule, extraDoc])
    await shot(p, '12-' + mode + '-selected')
    await press(previewButton(p))
    await ensurePreview(p)
    assert((await previewText(p)).includes(longCode))
    await shot(p, '12-' + mode + '-long')
    await press(role(d, '返回调整'))
    for (const path of [rule, rule, background]) await press(reorderButton(p, path, '上移'))
    await press(reorderButton(p, extraDoc, '移除'))
    assert.deepEqual(await selectionOrder(p), [rule, background, prompt])
    await press(previewButton(p))
    await ensurePreview(p)
    assert.equal(await previewText(p), joined)
    await shot(p, '12-' + mode + '-preview')
    await press(role(d, '返回调整'))
    assert.deepEqual(await selectionOrder(p), [rule, background, prompt])
    await press(reorderButton(p, rule, '下移'))
    await press(previewButton(p))
    await ensurePreview(p)
    assert.equal(
      await previewText(p),
      '[上下文] 订单背景\n' +
        contextText +
        '\n\n[Agent 规则] 接口约定\n' +
        ruleText +
        '\n\n[提示词] 技术评审\n' +
        promptText,
    )
    assert.deepEqual(await copies(p), [])
    await press(role(d, '关闭'))
    await closed(p)
    assert(await trigger.evaluate((el) => document.activeElement === el))
  })

test('TC-13 普通、空段、歧义与提示词逐项授权，纯空材料不可复制', async (t) => {
  const s = await sandbox(t)
  seed(s, {
    [fullPath]: fullText,
    [repeated]: repeatedText,
    [emptyRegion]: emptyRegionText,
    [noPrompt]: noPromptText,
    [empty]: ' \n  ',
  })
  const p = await s.open(),
    d = dialog(p)
  const paths = [fullPath, repeated, emptyRegion, noPrompt]
  await chooseForComposition(p, paths)
  for (const [i, path] of paths.entries()) {
    await requireReview(p, path)
    await acceptFull(p, path, [fullText, repeatedText, emptyRegionText, noPromptText][i])
  }
  const expected =
    '[上下文] 手写背景\n' +
    fullText +
    '\n\n[Agent 规则] 歧义规则\n' +
    repeatedText +
    '\n\n[上下文] 空段\n' +
    emptyRegionText +
    '\n\n[提示词] 仅全文\n' +
    noPromptText
  await assertComposition(p, expected)
  await click(d, '复制组合内容')
  await expectCopy(p, expected)
  await dismiss(p)
  await chooseForComposition(p, [empty])
  await requireReview(p, empty)
  await moveSelection(p, empty, '移除')
  await expectEmpty(p)
  assert.deepEqual(await copies(p), [expected])
})

test('TC-14、TC-15 取消、拒绝复制、退出和重载不保存清单', async (t) => {
  const s = await sandbox(t)
  seed(s, three)
  const p = await s.open(),
    d = dialog(p)
  const before = tree(s.base)
  await chooseForComposition(p, [rule, background, prompt])
  await assertComposition(p, joined)
  await dismiss(p)
  assert.deepEqual(await copies(p), [])
  await chooseForComposition(p, [])
  await expectEmpty(p)
  await selectPath(p, background)
  await selectPath(p, prompt)
  const expected = '[上下文] 订单背景\n' + contextText + '\n\n[提示词] 技术评审\n' + promptText
  await assertComposition(p, expected)
  await denied(p)
  await click(d, '复制组合内容')
  await visible(d, /请手动复制/)
  await shot(p, '14-manual')
  assert.equal(await field(d, '手动复制').inputValue(), expected)
  assert.deepEqual(await copies(p), [])
  assert(!(await p.locator('body').innerText()).includes('已复制'))
  await p.reload()
  await chooseForComposition(p, [])
  await expectEmpty(p)
  assert.deepEqual(tree(s.base), before)
  const storage = await p.evaluate(() =>
    JSON.stringify([localStorage, sessionStorage, history.state]),
  )
  noLeak(storage, [rule, background, prompt, '调用方', '事件通知', '评审 {{变更}}'])
})

for (const op of ['更新', '移走', '原样恢复', '同名重建'])
  test('TC-15 第二窗口' + op + '，旧内容不能复制且其他选择保留', async (t) => {
    const s = await sandbox(t)
    seed(s, three)
    const p = await s.open(),
      d = dialog(p),
      other = await s.open()
    await chooseForComposition(p, [rule, background, prompt])
    if (op !== '移走') await assertComposition(p, joined)
    const newer = '新版本必须单独核对'
    if (op === '更新') await editInWindow(other, background, material('订单背景', newer))
    else {
      await removeInWindow(other, background)
      if (op === '原样恢复') await restoreInWindow(other, background)
      if (op === '同名重建')
        await importOne(other, '重新导入.md', newer, 'contexts', '订单背景', '项目')
    }
    if (op === '移走') await previewButton(p).click()
    else await click(d, '复制组合内容')
    await assertStale(p, background)
    assert.deepEqual(await copies(p), [])
    if (op === '更新') await shot(p, '15-updated')
    if (op === '移走') {
      await moveSelection(p, background, '移除')
      assert.deepEqual(await selectionOrder(p), [rule, prompt])
      const two = '[Agent 规则] 接口约定\n' + ruleText + '\n\n[提示词] 技术评审\n' + promptText
      await assertComposition(p, two)
      await click(d, '复制组合内容')
      await expectCopy(p, two)
    } else {
      await reviewChange(p, background)
      assert.deepEqual(await selectionOrder(p), [rule, background, prompt])
      const expected = op === '原样恢复' ? joined : combined(ruleText, newer)
      await assertComposition(p, expected)
      await click(d, '复制组合内容')
      await expectCopy(p, expected)
    }
  })
test('TC-15 手写全文的授权只属于核对过的版本', async (t) => {
  const s = await sandbox(t)
  seed(s, { ...three, [fullPath]: fullText })
  const p = await s.open(),
    other = await s.open(),
    d = dialog(p)
  await chooseForComposition(p, [rule, fullPath, prompt])
  await requireReview(p, fullPath)
  await acceptFull(p, fullPath, fullText)
  await assertComposition(
    p,
    '[Agent 规则] 接口约定\n' +
      ruleText +
      '\n\n[上下文] 手写背景\n' +
      fullText +
      '\n\n[提示词] 技术评审\n' +
      promptText,
  )
  const changed = fullText + '\n新增的说明'
  await editInWindow(other, fullPath, changed)
  await click(d, '复制组合内容')
  await assertStale(p, fullPath)
  await reviewChange(p, fullPath)
  await requireReview(p, fullPath)
  assert.deepEqual(await copies(p), [])
  await acceptFull(p, fullPath, changed)
  const expected =
    '[Agent 规则] 接口约定\n' +
    ruleText +
    '\n\n[上下文] 手写背景\n' +
    changed +
    '\n\n[提示词] 技术评审\n' +
    promptText
  await assertComposition(p, expected)
  await click(d, '复制组合内容')
  await expectCopy(p, expected)
})
test('TC-15 复核服务暂时不可用时停止复制，重试同一份清单', async (t) => {
  const s = await sandbox(t)
  seed(s, three)
  const p = await s.open(),
    d = dialog(p)
  await chooseForComposition(p, [rule, background, prompt])
  await assertComposition(p, joined)
  await p.route(
    '**/api/library',
    (r) => r.fulfill({ status: 503, json: { error: '测试服务临时不可用' } }),
    { times: 1 },
  )
  await click(d, '复制组合内容')
  await visible(d, /不可用|读取失败|无法读取|无法核对|稍后重试/)
  assert.deepEqual(await copies(p), [])
  await click(d, '复制组合内容')
  await expectCopy(p, joined)
})

test('TC-15 同路径同内容外部替换不能继承旧授权', async (t) => {
  const s = await sandbox(t)
  seed(s, three)
  const p = await s.open()
  await chooseForComposition(p, [rule, background, prompt])
  await assertComposition(p, joined)
  const alternate = join(s.out, 'replacement.md')
  write(alternate, three[rule])
  fs.renameSync(alternate, join(s.root, rule))
  assert.equal(s.file(rule), three[rule])
  await click(dialog(p), '复制组合内容')
  await assertStale(p, rule)
  await reviewChange(p, rule)
  await assertComposition(p, joined)
  await click(dialog(p), '复制组合内容')
  await expectCopy(p, joined)
})

// TC-16 · 实施前副本只读退版与切回
test('TC-16 新旧服务只读切换，保留八类及本机状态', async (t) => {
  const old = process.env.V1_SNAPSHOT
  assert.ok(old, '请提供实施前已构建工作台的 V1_SNAPSHOT')
  assert.notEqual(fs.realpathSync(old), fs.realpathSync(repository))
  const baseline = read(new URL('../context/baseline.sha256', import.meta.url))
  const files = baseline
    .trim()
    .split('\n')
    .map((line) => line.split('  '))
    .filter(([, path]) => /^(templates\/|web\/(?!tests\/))/.test(path))
  assert(files.some(([, path]) => path === 'web/server/main.mjs'))
  for (const [hash, path] of files) assert.equal(digest(join(old, path)), hash, '旧版校验 ' + path)
  const oldVersion = () => code.map((part) => tree(join(old, part)))
  const oldSnapshot = oldVersion()
  console.log(
    '退版对照',
    files.length,
    '份源码和模板，前端',
    digest(join(old, 'web/dist/workbench/main.js')),
  )
  const prior = await import(pathToFileURL(join(old, 'web/server/main.mjs')).href)
  const s = await sandbox(t)
  configs(s)
  seed(s, { ...six, [source]: sourceText })
  const before = tree(s.base)
  const p = await s.open()
  assert.equal((await s.notes()).length, 7)
  assert.equal(await p.locator('.result-set .entry').count(), 6)
  for (const [path, txt] of Object.entries(six)) {
    await entry(p, path).click()
    await visible(reader(p), path)
    await click(
      reader(p),
      path === prompt ? '复制提示词' : path === skill ? '复制 Skill' : '复制全文',
    )
    await expectCopy(p, path === prompt ? promptText : txt)
    if (path === 'tools/经验.md') {
      await click(reader(p), '原有链接')
      await visible(reader(p), '旧案例内容。')
    }
    await click(reader(p), '返回列表')
  }
  await p.close()
  assert.deepEqual(tree(s.base), before)
  await s.api('save', { path: background, content: three[background] })
  assert.equal((await s.notes()).length, 8)
  await s.api('save', { path: rule, content: three[rule] })
  await s.api('favorite', { path: rule, active: true })
  const draft = await s.api('drafts', {
    fields: { category: 'contexts', name: '待恢复草稿', text: '草稿保留内容', path: background },
  })
  s.fixture('rules/专项/回收副本.md', material('回收副本', '仅存于回收站'))
  await s.apply({ action: 'trash', paths: ['rules/专项/回收副本.md'] })
  const state = await s.library(),
    bin = await s.trash(),
    book = tree(s.base)
  assert.equal(state.notes.length, 9)
  assert.equal(bin.length, 1)
  assert.deepEqual(state.favorites, [rule])
  const sync = await s.api('skill-sync/scan', { direction: 'export' })
  assert.deepEqual(
    sync.items.map((i) => i.name),
    ['demo'],
  )
  await s.launch(prior.app)
  const oldUI = await s.open()
  assert.equal(await role(oldUI, '组合使用').count(), 0)
  assert.equal(await oldUI.locator('.result-set .entry').count(), 6)
  assert.deepEqual(
    (await s.notes()).map((n) => n.path).sort(),
    [...Object.keys(six), source].sort(),
  )
  for (const [path, text] of Object.entries(six)) {
    await entry(oldUI, path).click()
    await visible(reader(oldUI), path)
    await click(reader(oldUI), '源码')
    assert.equal(await reader(oldUI).locator('pre.raw').textContent(), text)
    if (path === prompt) await shot(oldUI, '16-legacy')
    await click(reader(oldUI), '返回列表')
  }
  await oldUI.close()
  assert.deepEqual(tree(s.base), book)
  await s.launch()
  const back = await s.open()
  await role(back, '组合使用').waitFor()
  assert.equal(await back.locator('.result-set .entry').count(), 8)
  await click(back, '回收站')
  await visible(dialog(back), '回收副本')
  await shot(back, '16-current')
  assert.deepEqual(await s.library(), state)
  assert.deepEqual(await s.trash(), bin)
  assert.equal((await s.api('drafts/' + draft.id)).fields.text, '草稿保留内容')
  assert.deepEqual(tree(s.base), book)
  assert.deepEqual(oldVersion(), oldSnapshot)
})
