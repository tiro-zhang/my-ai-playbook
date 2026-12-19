import fs from 'node:fs'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { atomic, check, hash, resolve, stat } from './files.mjs'
import { directory, component, snapshot, contentVersion } from './trees.mjs'
import { plans, conflict, exact, message } from './operations.mjs'

const labels = { codex: 'Codex', claude: 'Claude Code', cursor: 'Cursor' }
const runFile = promisify(execFile)
async function invoke(home, tool, args) {
  try {
    const { stdout } = await runFile(tool, args, {
      cwd: home,
      timeout: 45000,
      maxBuffer: 4 * 1024 * 1024,
      killSignal: 'SIGKILL',
      env: {
        HOME: home,
        PATH: process.env.PATH,
        LANG: 'en_US.UTF-8',
        CODEX_HOME: join(home, '.codex'),
        CLAUDE_CONFIG_DIR: join(home, '.claude'),
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
      },
    })
    return args.includes('--json') ? JSON.parse(stdout) : null
  } catch (e) {
    check(
      false,
      e.code === 'ENOENT'
        ? '未找到 ' + labels[tool] + ' 命令行工具'
        : '工具没有返回可核对的结果，请检查版本、权限和本地市场',
    )
  }
}
const marketName = (row) => 'playbook-' + row.id.slice(0, 20)
function catalog(row, tool) {
  const market = marketName(row),
    name = row.name
  const codex = tool === 'codex'
  return {
    path: codex
      ? ['.agents', 'plugins', 'marketplace.json']
      : ['.claude-plugin', 'marketplace.json'],
    body: JSON.stringify(
      codex
        ? {
            name: market,
            interface: { displayName: 'Playbook · ' + name },
            plugins: [
              {
                name,
                source: { source: 'local', path: './package' },
                policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' },
                category: 'Productivity',
              },
            ],
          }
        : { name: market, owner: { name: 'Playbook' }, plugins: [{ name, source: './package' }] },
    ),
  }
}
function register(dir, row, tool) {
  const { path, body } = catalog(row, tool)
  const file = resolve(dir, path, true)
  if (!stat(file)) atomic(file, body)
  conflict(
    stat(file)?.size === Buffer.byteLength(body) && fs.readFileSync(file, 'utf8') === body,
    '本地市场清单与预览不符，请检查插件目录',
  )
}
function cacheState(home, tool, row) {
  const base = directory(home, ['.' + tool, 'plugins', 'cache'])
  const copies = []
  if (stat(base))
    for (const market of fs.readdirSync(base)) {
      if (market.startsWith('.')) continue
      const node = stat(join(base, market))
      check(!node?.isSymbolicLink(), '市场缓存为链接，请先核对')
      if (!node?.isDirectory()) continue
      const name = directory(base, [market, row.name])
      if (!stat(name)) continue
      for (const version of fs.readdirSync(name)) {
        if (version.startsWith('.')) continue
        const dir = directory(name, [component(version)])
        const { entries } = snapshot(dir)
        const digest = contentVersion(
          entries.filter(
            (e) =>
              tool !== 'codex' ||
              e.path !== '.codex-marketplace-install.json' ||
              row.hasInstallRecord,
          ),
        )
        copies.push({ market, version, digest })
      }
    }
  return copies
}
function planTarget(home, tool, plugin) {
  const { row, tree } = plugin
  const market = marketName(row)
  const base = { id: tool, name: labels[tool], market, commands: [], status: 'blocked' }
  if (!(row.formats.includes(tool) || row.formats.includes('portable')))
    return { ...base, detail: '没有匹配的插件清单，保留原格式' }
  if (tool === 'cursor')
    return {
      ...base,
      status: 'manual',
      detail:
        '在 Cursor 的 Customize → Plugins 中搜索 ' +
        row.name +
        '，核对来源与版本 ' +
        (row.version || '未声明') +
        ' 后选择 Install。若市场无对应版本，请保留快照。',
    }
  if (
    !/^[a-z0-9][a-z0-9._-]*$/.test(row.name) ||
    !row.version ||
    !/^[a-zA-Z0-9][\w.+-]*$/.test(row.version)
  )
    return { ...base, detail: '自动安装需要明确的插件标识和版本' }
  try {
    const copies = cacheState(home, tool, {
      ...row,
      hasInstallRecord: tree.entries.some((e) => e.path === '.codex-marketplace-install.json'),
    })
    const stamp = hash(JSON.stringify(copies))
    if (copies.length) {
      if (
        copies.length === 1 &&
        copies[0].version === row.version &&
        copies[0].digest === row.digest
      )
        return {
          ...base,
          stamp,
          status: 'verify',
          detail: '检测到相同副本，仅核对安装记录',
          commands: [tool + ' plugin list --json'],
        }
      return {
        ...base,
        stamp,
        detail:
          '已有同名副本或版本冲突，保留原件 · ' +
          copies.map((c) => c.market + ' / ' + c.version).join('、'),
      }
    }
    const path = '.playbook/plugins/' + row.id
    return {
      ...base,
      stamp,
      status: 'install',
      detail: '将登记本地市场并安装到用户目录，可能改动配置、依赖和缓存。',
      commands: [
        tool + ' plugin list --json',
        ...(tool === 'codex'
          ? [
              'codex plugin marketplace add ' + path,
              'codex plugin add ' + row.name + '@' + market + ' --json',
            ]
          : [
              'claude plugin install ' +
                row.name +
                ' --marketplace ' +
                path +
                ' --scope user --json',
            ]),
        tool + ' plugin list --json',
      ],
    }
  } catch (e) {
    return { ...base, detail: message(e) }
  }
}

export function pluginInstall(home, load, runner = invoke) {
  const tokens = plans()
  let running = false
  function preview(input) {
    exact(input, ['id', 'targets'])
    const { id, targets } = input
    check(
      Array.isArray(targets) &&
        targets.length &&
        targets.length <= 3 &&
        targets.every((t) => typeof t === 'string' && Object.hasOwn(labels, t)) &&
        new Set(targets).size === targets.length,
      '请选择有效的安装目标',
    )
    const plugin = load(id)
    const items = targets.map((tool) => planTarget(home, tool, plugin))
    return { items, token: tokens.issue({ id, items, version: plugin.tree.version }) }
  }
  async function install(id, version, item) {
    const tool = item.id
    const current = () => {
      const plugin = load(id)
      conflict(plugin.tree.version === version, '插件文件已变化，请重新核对')
      const state = planTarget(home, tool, plugin)
      conflict(state.status === item.status && state.stamp === item.stamp, '目标已变化，请重新核对')
      return plugin
    }
    const { dir, row } = current()
    if (!['install', 'verify'].includes(item.status))
      return { status: item.status, warning: item.detail }
    const codex = tool === 'codex',
      expected = row.name + '@' + marketName(row)
    const run = (args) => runner(home, tool, args)
    const listing = async () => {
      const output = await run(['plugin', 'list', '--json'])
      const rows = codex ? output?.installed : output
      check(Array.isArray(rows), '无法核对已安装插件')
      return rows.filter((r) => (codex ? r.pluginId : r.id)?.split('@')[0] === row.name)
    }
    directory(home, ['.' + tool], true)
    const before = await listing()
    current()
    if (item.status === 'verify') {
      const copy = cacheState(home, tool, row)[0]
      conflict(
        before.some(
          (r) =>
            (codex ? r.pluginId : r.id) === row.name + '@' + copy.market &&
            r.version === row.version &&
            (codex ? r.installed === true : r.scope === 'user'),
        ),
        '仅找到缓存，未核实安装记录',
      )
      return { status: 'skipped', warning: '已一致，无需安装' }
    }
    conflict(!before.length, '工具已有同名插件，请先核对')
    register(dir, row, tool)
    if (codex) {
      await run(['plugin', 'marketplace', 'add', dir])
      current()
      register(dir, row, tool)
      await run(['plugin', 'add', expected, '--json'])
    } else
      await run(['plugin', 'install', row.name, '--marketplace', dir, '--scope', 'user', '--json'])
    const after = await listing()
    const saved = load(id)
    const verified = after.find(
      (r) =>
        (codex ? r.pluginId : r.id) === expected &&
        r.version === row.version &&
        (codex ? r.installed === true : r.scope === 'user'),
    )
    conflict(
      verified && planTarget(home, tool, saved).status === 'verify',
      '工具返回后未核实安装记录、版本或文件，请检查工具',
    )
    return {
      status: 'installed',
      detail:
        '已核对 ' + row.name + ' ' + row.version + ' 的安装记录和文件。请另行确认加载与授权。',
    }
  }
  async function commit(input) {
    conflict(!running, '其他安装正在进行，请稍后重新核对')
    const { id, version, items } = tokens.take(input)
    const results = []
    running = true
    try {
      for (const item of items) {
        const base = { id: item.id, name: item.name }
        try {
          results.push({ ...base, ...(await install(id, version, item)) })
        } catch (e) {
          results.push({
            ...base,
            status: 'failed',
            error: message(e) + '。请核对工具和市场状态后再试。',
          })
        }
      }
      return { results }
    } finally {
      running = false
    }
  }
  return { preview, commit, cancel: tokens.cancel }
}
