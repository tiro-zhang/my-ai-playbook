import fs from 'node:fs'
import { join, sep, isAbsolute, relative } from 'node:path'
import { tmpdir } from 'node:os'
import { check, hash, stat } from './files.mjs'
import { component, directory, inventory, snapshot, readChecked, summary } from './trees.mjs'
import { message, conflict } from './operations.mjs'
import { skillHeader } from './skill-header.mjs'
import { githubSource, gitFile, verifyBlob, batchLimit } from './github-skills.mjs'
import { openRepository } from './shallow-git.mjs'

const manifests = {
  codex: '.codex-plugin/plugin.json',
  claude: '.claude-plugin/plugin.json',
  cursor: '.cursor-plugin/plugin.json',
  portable: 'plugin.json',
}
const MiB = 1024 * 1024
const roots = {
  codex: ['.codex', 'plugins', 'cache'],
  claude: ['.claude', 'plugins', 'cache'],
  cursor: ['.cursor', 'plugins'],
}
const folded = (path) => path.normalize('NFC').toLowerCase()
const within = (path, parent) =>
  folded(path) === folded(parent) || folded(path).startsWith(folded(parent) + sep)
const privateDir = (name) =>
  name.startsWith('.') || /^(library|credentials?|secrets?|node_modules)$/i.test(name)
function customRoot(project, home, raw) {
  check(typeof raw === 'string' && raw.length > 0 && raw.length < 1024, '请指定插件目录')
  const name = isAbsolute(raw) ? relative(home, raw) : raw.replace(/^~\//, '')
  const parts = name.replace(/\/$/, '').split('/').map(component)
  check(
    !raw.split('/').includes('..') && !parts.some(privateDir),
    '请使用主目录内的非隐藏专用插件目录',
  )
  const path = join(home, ...parts)
  check(!within(path, project) && !within(project, path), '插件目录不能与工作台项目重叠')
  return parts
}

function inspectSecrets(file, data) {
  const text = data.toString('utf8')
  const secret =
    /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|\b(?:gh[pousr]_|github_pat_|sk-[a-zA-Z0-9_-]{10})[a-zA-Z0-9_-]{10,}/
  check(!secret.test(text), '文件疑似含有凭据，请脱敏后重新扫描')
  if (/\.(?:json|ya?ml|toml|ini|conf|env|jsonc)$/i.test(file)) {
    const values = text.matchAll(
      /["']?[\w.-]{0,64}(?:token|password|secret|api[_-]?key|authorization)["']?\s*[:=]\s*["']?([^"'\n,}\]]+)/gi,
    )
    for (const [, raw] of values) {
      const v = raw.trim()
      check(
        !v || /^(?:bearer\s+)?(?:\$\{?[\w.:-]+\}?|null|false|true|<[^>]*>)$/i.test(v),
        '配置疑似含有凭据，请脱敏后重新扫描',
      )
    }
    check(
      !/\bBearer\s+[\w.+\/=-]{8,}|https?:\/\/[^\s/"]+:[^\s/"]+@/i.test(text),
      '配置疑似含有凭据，请脱敏后重新扫描',
    )
  }
}
const badFile =
  /(^|\/)(?:\.git|\.env(?:\..*)?|\.npmrc|\.netrc|\.ssh|id_rsa|id_ed25519|(?:credentials?|secrets?|auth)\.json|[^/]+\.(?:key|pem|p12|pfx))$/i

export function inspectPlugin(dir, listing = inventory(dir)) {
  const list = listing.entries
  const info = summary(list)
  check(list.length <= 10000 && info.size <= batchLimit, '单个插件上限为 64 MiB、10000 项')
  for (const e of list) {
    check(!badFile.test(e.path), '包含敏感文件或 Git 元数据，请先整理干净的插件目录')
    check(e.size <= 8 * MiB, '插件单文件上限为 8 MiB')
  }
  const tree = snapshot(dir)
  const files = new Map(tree.entries.filter((e) => e.type === 'file').map((e) => [e.path, e]))
  const read = (path) => readChecked(join(dir, path), files.get(path))
  for (const path of files.keys()) inspectSecrets(path, read(path))
  const formats = [],
    records = []
  for (const [format, path] of Object.entries(manifests)) {
    if (!files.has(path)) continue
    check(files.get(path).size <= MiB, '插件清单超过 1 MiB')
    let meta
    try {
      meta = JSON.parse(new TextDecoder('utf8', { fatal: true }).decode(read(path)))
    } catch {
      check(false, '插件清单不是有效的 UTF-8 JSON')
    }
    check(
      typeof meta?.name === 'string' && /^[\w][\w.-]{0,119}$/.test(meta.name),
      '插件清单缺少有效名称',
    )
    check(!records.length || records[0].name === meta.name, '多个插件清单名称不一致')
    formats.push(format)
    records.push(meta)
  }
  const meta = records[0]
  check(meta, '未找到插件清单')
  const versions = new Set(records.map((m) => m.version).filter((v) => typeof v === 'string' && v))
  check(versions.size <= 1, '多个插件清单版本不一致')
  const version = [...versions][0] ?? ''
  check(version.length <= 96, '版本标识过长')
  const capabilities = []
  for (const [label, field, path] of [
    ['MCP', 'mcpServers', '.mcp.json'],
    ['Agents', 'agents', 'agents/'],
    ['Hooks', 'hooks', 'hooks/'],
    ['Commands', 'commands', 'commands/'],
    ['Apps', 'apps', '.app.json'],
    ['Rules', 'rules', 'rules/'],
    ['LSP', 'lspServers', '.lsp.json'],
  ])
    if (
      records.some((m) => m[field]) ||
      [...files.keys()].some((p) => p === path || (path.endsWith('/') && p.startsWith(path)))
    )
      capabilities.push(label)

  const declared = records.flatMap((m) => m.skills ?? [])
  const paths = new Set(
    (declared.length ? declared : ['skills']).map((p) => {
      check(typeof p === 'string', '无法识别插件 Skill 目录声明')
      const cleaned = p
        .replace(/^\.\//, '')
        .replace(/\/$/, '')
        .replace(/\/SKILL\.md$/, '')
      cleaned.split('/').forEach(component)
      return cleaned
    }),
  )
  const skills = []
  check(paths.size <= 100, '插件声明的 Skill 目录过多')
  for (const [path, entry] of files) {
    if (!path.endsWith('/SKILL.md')) continue
    const parts = path.split('/').slice(0, -1)
    const name = parts.pop(),
      root = parts.join('/')
    if (!paths.has(root) && !paths.has([...parts, name].join('/'))) continue
    check(skills.length < 500, '单插件最多识别 500 个 Skill')
    const skill = { name, path, root }
    try {
      check(entry.size <= MiB, 'Skill 入口过大')
      skill.description = skillHeader(read(path).toString('utf8'), name).slice(0, 300)
    } catch (e) {
      skill.error = message(e)
    }
    skills.push(skill)
  }
  for (const s of skills)
    if (skills.filter((t) => s.name === t.name).length > 1) s.error = '包内同名，无法唯一定位'
  conflict(listing.version === inventory(dir).version, '读取插件时内容变化，请重试')
  return {
    tree,
    description: typeof meta.description === 'string' ? meta.description : '',
    info: {
      name: meta.name,
      version,
      formats,
      capabilities,
      skills,
      ...info,
      description: typeof meta.description === 'string' ? meta.description.slice(0, 600) : '',
      digest: tree.digest,
    },
  }
}

function hasManifest(dir) {
  return Object.values(manifests).some((p) => {
    const parts = p.split('/')
    const name = parts.pop()
    return !!stat(join(directory(dir, parts), name))
  })
}

// Candidate paths never come from a subsequent browser request.
export function discoverLocal(project, home, tool, custom, found, fail) {
  const root = tool === 'custom' ? customRoot(project, home, custom) : roots[tool]
  check(Array.isArray(root), '插件来源无效')
  const base = directory(home, root)
  check(stat(base)?.isDirectory(), '目录不存在')
  let visits = 0
  function walk(parts) {
    check(++visits <= 2500, '目录过多，请缩小范围')
    const dir = directory(base, parts)
    if (hasManifest(dir)) {
      const path = parts.join('/') || '.'
      const source = tool === 'custom' ? '自定义 · ' + root.at(-1) : tool
      found({
        base: home,
        parts: [...root, ...parts],
        source,
        path,
        key: hash(JSON.stringify([tool, root, parts])),
        commit: '',
      })
      return
    }
    if (parts.length === 5) return
    for (const node of fs.readdirSync(dir, { withFileTypes: true })) {
      if (
        tool === 'custom'
          ? privateDir(node.name)
          : node.name.startsWith('.') || node.name === 'node_modules'
      )
        continue
      if (node.isSymbolicLink()) {
        fail(node.name, '已跳过链接')
        continue
      }
      if (node.isDirectory()) {
        try {
          walk([...parts, component(node.name)])
        } catch (e) {
          if (visits > 2500) throw e
          fail(node.name, message(e))
        }
      }
    }
  }
  walk([])
}

const pending = new Set()
export function cleanPluginTemps(temps = pending) {
  for (const path of temps) {
    if (!pending.has(path)) continue
    try {
      fs.rmSync(path, { force: true, recursive: true, maxRetries: 2 })
      pending.delete(path)
    } catch {
      console.warn('未能清理插件临时目录，请检查系统临时目录中的 ' + path.split('/').at(-1))
    }
  }
}

export async function discoverGit(url, run, found, fail, temps) {
  const input = githubSource(url)
  const repo = await openRepository(input, run)
  try {
    const { folder, tree, commit } = repo
    const source = 'GitHub · ' + input.owner + '/' + input.repo
    const paths = new Set()
    for (const f of tree) {
      for (const p of Object.values(manifests)) {
        if (f.path !== p && !f.path.endsWith('/' + p)) continue
        const dir = f.path.slice(0, -p.length).replace(/\/$/, '')
        if (
          (!folder || dir === folder) &&
          !dir.split('/').some((x) => x.startsWith('.') || x === 'node_modules')
        )
          paths.add(dir)
      }
    }
    check(paths.size && paths.size <= 100, '未找到插件清单或候选超过 100 个，请核对目录链接')
    let total = 0
    for (const path of paths) {
      if ([...paths].some((p) => p !== path && (!p || path.startsWith(p + '/')))) continue
      try {
        const prefix = path ? path + '/' : ''
        const files = tree
          .filter((e) => e.path.startsWith(prefix) && e.type !== 'tree')
          .map((e) => gitFile(e, e.path.slice(prefix.length)))
        total += summary(files).size
        check(total <= batchLimit, 'GitHub 候选合计超过 64 MiB，请粘贴具体目录链接')
        const buffers = await repo.read(files)
        const temp = fs.mkdtempSync(join(tmpdir(), 'playbook-plugin-'))
        pending.add(temp)
        temps.push(temp)
        for (const [i, f] of files.entries()) {
          const parts = f.path.split('/')
          const name = parts.pop()
          const target = join(directory(temp, parts, true), name)
          fs.writeFileSync(target, verifyBlob(buffers[i], f), { flag: 'wx', mode: 0o600 })
          fs.chmodSync(target, 0o600 | f.exec)
        }
        found({
          base: temp,
          parts: [],
          source,
          path: path || '.',
          key: hash(JSON.stringify([source, path])),
          commit,
        })
      } catch (e) {
        fail(path || source, message(e))
      }
    }
  } finally {
    repo.close()
  }
}
