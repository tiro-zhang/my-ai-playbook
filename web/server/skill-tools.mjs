import fs from 'node:fs'
import { join, relative, sep, isAbsolute } from 'node:path'
import { randomUUID } from 'node:crypto'
import { check, stat, atomic, hash, resolve } from './files.mjs'
import { directory, component } from './trees.mjs'
import { exact, conflict, locked, plans } from './operations.mjs'
import { isSlug } from './skill-header.mjs'

export const workDir = /^\.playbook-sync-[a-f0-9-]{36}$/
const builtins = [
  ['codex', 'Codex 用户目录', 'C'],
  ['agents', '通用用户目录', 'A'],
  ['claude', 'Claude Code', '✳'],
  ['dsh', 'DeepSeek Harness', 'D'],
  ['cursor', 'Cursor', '◈'],
  ['project', '项目目录', 'P'],
].map(([id, label, icon]) => ({
  id,
  label,
  icon,
  path: id === 'project' ? '.agents/skills/' : '~/.' + id + '/skills/',
  write: id !== 'project',
}))
const presets = new Map(builtins.map((t) => [t.id, t]))
const icons = ['◆', '✳', '●', '▲', '★', '◎']
const fold = (s) => s.normalize('NFC').toLowerCase()
const under = (parent, path) => path === parent || path.startsWith(parent + sep)
const overlaps = (a, b) => under(a, b) || under(b, a)
export function identity(path) {
  const s = stat(path)
  check(s?.isDirectory(), '目录不存在或包含链接')
  return [s.dev, s.ino, s.birthtimeMs].join(':')
}
function partsOf(path) {
  check(
    typeof path === 'string' &&
      path.length <= 512 &&
      !/[?*~$<>|:"\u0000-\u001f]/.test(path.replace(/^~\//, '')),
    '请填写主目录下的相对路径',
  )
  const parts = path.replace(/^~\//, '').replace(/\/$/, '').split('/').map(component)
  check(
    !parts.some((p) =>
      /^(?:\.ssh|\.aws|\.gnupg|\.kube|\.docker|\.config|\.git|\.playbook|\.env|\.npm|\.cache|\.local|\.password-store|\.trash|library|plugins?|cache|skills-cursor|credentials?|secrets?|\.system|\.playbook-sync-.*)$/i.test(
        p,
      ),
    ),
    '不能登记敏感目录或系统保留目录',
  )
  return parts
}
function fields(input) {
  const { label, icon, path, write } = input
  check(
    typeof label === 'string' &&
      label.trim() &&
      label.length <= 48 &&
      !/[\x00-\x1f/\\]/.test(label) &&
      icons.includes(icon) &&
      typeof write === 'boolean',
    '请检查工具名称、图标和权限',
  )
  return { label: label.trim(), icon, write, path: '~/' + partsOf(path).join('/') + '/' }
}

export function skillTools(project, home) {
  const book = fs.realpathSync(directory(project))
  const base = fs.realpathSync(directory(home))
  const approvals = new Map(),
    tokens = plans()
  const config = () => join(directory(book, ['.playbook']), 'skill-tools.json')
  function load() {
    const path = config()
    if (!stat(path)) return { revision: '', custom: [], disabled: [], epochs: {} }
    try {
      const s = stat(path)
      check(s.isFile() && s.nlink === 1 && s.size < 1024 * 1024, '设置不可用')
      const bytes = fs.readFileSync(path)
      const data = JSON.parse(bytes.toString('utf8'))
      exact(data, ['version', 'custom', 'disabled', 'epochs'])
      const { custom, disabled, epochs = {} } = data
      exact(epochs, [...presets.keys()])
      check(
        Object.values(epochs).every((x) => typeof x === 'string'),
        '版本不支持',
      )
      check(
        data.version === 1 &&
          Array.isArray(disabled) &&
          disabled.every((x) => presets.has(x)) &&
          Array.isArray(custom),
        '版本不支持',
      )
      const ids = new Set()
      for (const t of custom) {
        exact(t, ['id', 'label', 'icon', 'write', 'path', 'stamp', 'grant', 'enabled'])
        check(
          /^tool-[a-f0-9-]{36}$/.test(t.id) &&
            !ids.has(t.id) &&
            typeof t.enabled === 'boolean' &&
            typeof t.stamp === 'string' &&
            typeof t.grant === 'string' &&
            fields(t).path === t.path,
          '工具配置无效',
        )
        ids.add(t.id)
      }
      return { custom, disabled, epochs, revision: hash(bytes) }
    } catch {
      check(false, '工具设置损坏或版本不支持，请核对 .playbook/skill-tools.json，原文件已保留')
    }
  }
  function list(data) {
    return [
      ...builtins.map((t) => ({
        ...t,
        grant: data.epochs[t.id],
        enabled: !data.disabled.includes(t.id),
        active: true,
      })),
      ...data.custom.map((t) => ({
        ...t,
        custom: true,
        active: approvals.get(t.id) === hash(JSON.stringify(t)),
      })),
    ]
  }
  function tools(input) {
    exact(input, [])
    const data = load()
    return {
      revision: data.revision,
      icons,
      tools: list(data).map(({ stamp, grant, ...rest }) => rest),
    }
  }
  function customDir(path, rows, id, inspect) {
    const parts = partsOf(path)
    const full = join(base, ...parts)
    check(!overlaps(fold(book), fold(full)), '不能使用工作台项目或其上级目录')
    for (const other of rows) {
      if (other.id === id || other.id === 'project') continue
      const a = fold(path),
        b = fold(other.path)
      check(
        path === other.path || (!a.startsWith(b) && !b.startsWith(a)),
        '与已有工具目录重叠或大小写冲突',
      )
    }
    const dir = directory(base, parts)
    const stamp = identity(dir)
    const actual = relative(base, fs.realpathSync(dir))
    check(
      !isAbsolute(actual) && actual.normalize('NFC') === parts.join(sep).normalize('NFC'),
      '请使用目录的实际名称',
    )
    if (inspect) {
      for (const node of fs.readdirSync(dir, { withFileTypes: true })) {
        if (node.name === '.DS_Store' && node.isFile()) continue
        if (node.isDirectory() && workDir.test(node.name)) continue
        check(
          node.isDirectory() &&
            isSlug(node.name) &&
            stat(join(dir, node.name, 'SKILL.md'))?.isFile(),
          '请选择空目录或仅存放标准 Skill 包的目录',
        )
      }
    }
    return { dir, stamp }
  }
  function lookup(rows, id, write = false) {
    const item = rows.find((t) => t.id === id)
    check(
      item && item.enabled && item.active && (!write || item.write),
      '工具未启用、未激活或未授权',
    )
    return item
  }
  function root(rows, id, create = false) {
    if (id === 'library') return directory(book, ['skills'], create)
    const t = lookup(rows, id, create)
    if (t.custom) {
      const { dir, stamp } = customDir(t.path, rows, id, false)
      conflict(stamp === t.stamp, '工具目录已更换，请重新登记')
      return dir
    }
    const local = id === 'project'
    const parts = local ? ['.agents', 'skills'] : ['.' + id, 'skills']
    const dir = directory(local ? book : base, parts)
    if (!local) check(!overlaps(fold(dir), fold(book)), '用户目录与项目目录重叠')
    return create ? directory(base, parts, true) : dir
  }
  function toolPreview(input) {
    exact(input, ['action', 'id', 'revision', 'label', 'path', 'icon', 'write'])
    const data = load(),
      rows = list(data)
    const { action, id, revision } = input
    conflict(data.revision === revision, '设置已变更，请重新打开工具管理')
    const old = rows.find((t) => t.id === id)
    check(action === 'add' ? !id : !!old, '工具不存在')
    check(
      ['add', 'edit', 'activate', 'disable', 'enable', 'remove'].includes(action),
      '工具操作无效',
    )
    check(!old || old.custom || ['disable', 'enable'].includes(action), '内置目录只能启停')
    let entry = old
    if (action === 'add' || action === 'edit')
      entry = { id: id || 'tool-' + randomUUID(), ...fields(input), enabled: true, custom: true }
    if (['add', 'edit', 'activate', 'enable'].includes(action) && entry.custom) {
      const { stamp } = customDir(entry.path, rows, id, true)
      if (action === 'activate' || action === 'enable')
        conflict(entry.stamp === stamp, '目录已更换，请编辑后重新登记')
      entry = { ...entry, stamp, grant: randomUUID(), enabled: true }
    }
    const related = rows
      .filter((t) => t.id !== entry.id && t.path === entry.path)
      .map((t) => t.label)
    const token = tokens.issue({ action, revision, entry })
    return {
      token,
      action,
      related,
      label: entry.label,
      path: entry.path,
      write: entry.write,
      icon: entry.icon,
    }
  }
  function toolCommit(input) {
    const { action, revision, entry } = tokens.take(input)
    return locked(book, () => {
      const data = load(),
        rows = list(data)
      conflict(data.revision === revision)
      let { custom, disabled, epochs } = data
      const { id } = entry
      let activate
      if (entry.custom) {
        custom = custom.filter((t) => t.id !== id)
        if (action !== 'remove') {
          const { active, custom: flag, ...value } = entry
          value.enabled = action !== 'disable'
          if (value.enabled) {
            conflict(customDir(value.path, rows, id, true).stamp === value.stamp)
            activate = hash(JSON.stringify(value))
          }
          custom.push(value)
        }
      } else {
        epochs[id] = randomUUID()
        disabled =
          action === 'disable' ? [...new Set([...disabled, id])] : disabled.filter((x) => x !== id)
      }
      const bytes = JSON.stringify({ version: 1, disabled, custom, epochs }, null, 2) + '\n'
      check(Buffer.byteLength(bytes) < 1024 * 1024, '工具设置过大')
      atomic(resolve(book, ['.playbook', 'skill-tools.json'], true), bytes, revision)
      if (activate) approvals.set(id, activate)
      else approvals.delete(id)
      return tools({})
    })
  }
  return {
    tools,
    toolPreview,
    toolCommit,
    toolCancel: tokens.cancel,
    lookup,
    root,
    rows(revision) {
      const data = load()
      if (revision !== undefined)
        conflict(revision === data.revision, '工具设置已改变，请重新扫描或比较')
      return list(data)
    },
  }
}
