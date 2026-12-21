import fs from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { check, stat, hash, resolve, atomic } from './files.mjs'
import { conflict, execute, exact, locked, message, plans } from './operations.mjs'
import { directory, readChecked, moveFree, snapshot, inventory } from './trees.mjs'
import { changes, copyPack } from './skill-packages.mjs'
import { discoverGit, discoverLocal, inspectPlugin, cleanPluginTemps } from './plugin-packages.mjs'
import { pluginInstall } from './plugin-install.mjs'

const validId = (id) => typeof id === 'string' && /^[a-f0-9]{64}$/.test(id)
const identity = ({ key, source, path, commit, digest }) =>
  hash(JSON.stringify([key, source, path, commit, digest]))
const initialNotes = { category: '', tags: [], note: '' }
function validateNotes({ category, tags, note }) {
  check(
    typeof category === 'string' &&
      category.length <= 48 &&
      Array.isArray(tags) &&
      tags.length <= 40 &&
      tags.every((t) => typeof t === 'string' && t.length <= 48) &&
      typeof note === 'string' &&
      note.length <= 8000,
    '分类和单个标签限 48 字，最多 40 个标签，备注限 8000 字',
  )
}
function metadata(dir, name) {
  const file = resolve(dir, [name])
  check(stat(file)?.size <= 1024 * 1024, '插件记录不可用')
  const raw = fs.readFileSync(file, { flag: fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW })
  return { file, revision: hash(raw), value: JSON.parse(raw) }
}
export function pluginLibrary(project, { home = homedir(), gitRunner, pluginRunner } = {}) {
  const libraryId = hash(project)
  project = fs.realpathSync(project)
  home = fs.realpathSync(home)
  const sessions = new Map(),
    tokens = plans()
  let closed = false
  const root = (create = false) => directory(project, ['.playbook', 'plugins'], create)
  // Reuse parsed headers for repeated reads within a transfer. inventory checks
  // directory and file identities, sizes, modes, mtimes and ctimes on every hit.
  let last
  function load(id) {
    check(validId(id), '插件标识无效')
    const dir = directory(root(), [id])
    const { value: source, revision: version } = metadata(dir, 'source.json')
    exact(source, ['source', 'path', 'commit', 'key', 'digest', 'saved'])
    check(
      identity(source) === id && Object.values(source).every((v) => typeof v === 'string'),
      '插件来源清单已变化',
    )
    const notes = metadata(dir, 'notes.json')
    exact(notes.value, ['category', 'tags', 'note'])
    validateNotes(notes.value)
    const pack = directory(dir, ['package'])
    const listing = inventory(pack)
    if (last?.id !== id || last.version !== listing.version) {
      last = { id, version: listing.version, ...inspectPlugin(pack, listing) }
    }
    const { tree, info } = last
    conflict(tree.digest === source.digest, '插件快照已变化，请核对文件')
    return {
      dir,
      pack,
      tree,
      notes,
      description: last.description,
      stamp: hash(JSON.stringify([libraryId, id, version, notes.revision, tree.version])),
      row: { ...info, ...source, id, ...notes.value, revision: notes.revision },
    }
  }
  function catalog() {
    const items = []
    if (stat(root()))
      for (const id of fs.readdirSync(root())) {
        if (id.startsWith('.pending-')) {
          items.push({ id, error: '有未完成的插件快照，请核对 .playbook/plugins/' + id })
          continue
        }
        if (!validId(id)) continue
        items.push({ id })
      }
    return items
  }
  function list(input) {
    exact(input, [])
    const items = [],
      errors = []
    for (const { id, error } of catalog()) {
      if (error) errors.push(error)
      else
        try {
          items.push(load(id).row)
        } catch (e) {
          errors.push(id.slice(0, 10) + ' · ' + message(e))
        }
    }
    return { items: items.sort((a, b) => b.saved.localeCompare(a.saved)), errors }
  }
  function notes(input) {
    exact(input, ['id', 'category', 'tags', 'note', 'revision'])
    validateNotes(input)
    return locked(project, () => {
      const { file, revision } = load(input.id).notes
      conflict(revision === input.revision, '备注已被修改，请刷新后重新核对')
      const { category, tags, note } = input
      const raw = JSON.stringify({ category, tags, note })
      atomic(file, raw, revision)
      return { revision: hash(raw) }
    })
  }
  function read(input) {
    exact(input, ['id', 'path', 'stamp'])
    const { pack, tree, stamp, row, description } = load(input.id)
    if (input.stamp !== undefined) conflict(input.stamp === stamp, '内容已变化，请重新检索')
    const files = tree.entries.filter((e) => e.type === 'file')
    const file =
      input.path === undefined
        ? (files.find((e) => /^readme\.md$/i.test(e.path)) ??
          files.find((e) => e.path.endsWith('plugin.json')))
        : files.find((e) => e.path === input.path)
    check(file, '请选择清单内文件')
    const data = readChecked(resolve(pack, file.path.split('/')), file)
    const text = data.toString('utf8')
    return {
      ...(input.stamp ? { item: { ...row, description } } : {}),
      entries: tree.entries,
      file,
      text: !data.includes(0) && Buffer.from(text).equals(data) ? text : null,
    }
  }
  function source(id, name, digest) {
    const { pack, row } = load(id)
    const skill = row.skills.find((s) => s.name === name && !s.error)
    conflict(row.digest === digest && skill, '请重新选择插件内的有效 Skill')
    return directory(pack, skill.root ? skill.root.split('/') : [])
  }
  function release(input) {
    exact(input, ['ticket'])
    const session = sessions.get(input.ticket)
    if (session) {
      sessions.delete(input.ticket)
      clearTimeout(session.timer)
      cleanPluginTemps(session.temps)
    }
    return { released: true }
  }
  async function scan(input) {
    exact(input, ['tools', 'custom', 'url'])
    const { tools = [], custom = '', url = '' } = input
    check(
      Array.isArray(tools) &&
        tools.every((t) => ['codex', 'claude', 'cursor'].includes(t)) &&
        typeof custom === 'string' &&
        typeof url === 'string' &&
        (tools.length || custom || url),
      '请选择扫描来源',
    )
    check(sessions.size < 8, '扫描窗口过多，请先关闭其他扫描窗口')
    const ticket = randomUUID(),
      rows = new Map(),
      errors = [],
      temps = []
    const fail = (path, reason) => errors.push(path + ' · ' + reason)
    function found(loc) {
      const { source, path, commit } = loc
      try {
        check(rows.size < 100, '候选超过 100 项，请缩小范围')
        const { info, tree } = inspectPlugin(directory(loc.base, loc.parts))
        const key =
          ['codex', 'claude', 'cursor'].includes(source) && path.split('/').length >= 3
            ? hash(JSON.stringify([source, path.split('/').slice(0, -1), info.name]))
            : loc.key
        const row = { ...info, source, path, commit, key }
        row.id = identity(row)
        rows.set(row.id, { row, loc, version: tree.version })
      } catch (e) {
        fail(source + ' · ' + path, message(e))
      }
    }
    for (const tool of new Set(custom ? [...tools, 'custom'] : tools)) {
      const before = rows.size
      try {
        discoverLocal(project, home, tool, custom, found, fail)
        if (before === rows.size) fail(tool, '未找到可收录插件')
      } catch (e) {
        fail(tool, message(e))
      }
    }
    if (url)
      try {
        await discoverGit(url, gitRunner, found, fail, temps)
      } catch (e) {
        fail('GitHub', message(e))
      }
    if (closed || !rows.size) {
      cleanPluginTemps(temps)
      return { ticket, items: [], errors }
    }
    const timer = setTimeout(() => release({ ticket }), 600000)
    timer.unref()
    sessions.set(ticket, { timer, rows, temps, expires: Date.now() + 600000 })
    return { ticket, items: [...rows.values()].map((x) => x.row), errors }
  }
  function selected(ticket, id) {
    const session = sessions.get(ticket),
      item = session?.rows.get(id)
    conflict(item && session.expires > Date.now(), '扫描结果已失效，请重新扫描')
    const dir = directory(item.loc.base, item.loc.parts)
    const tree = snapshot(dir)
    conflict(tree.version === item.version, '插件来源已变化，请重新扫描')
    return { row: item.row, tree, dir }
  }
  function preview(input) {
    exact(input, ['ticket', 'ids'])
    const { ticket, ids } = input
    check(
      Array.isArray(ids) && ids.length && ids.length <= 100 && new Set(ids).size === ids.length,
      '请勾选不同的插件',
    )
    const saved = list({}).items
    const items = ids.map((id) => {
      const { row, tree } = selected(ticket, id)
      const existing = saved.find((s) => s.id === id)
      const prior = existing ?? saved.find((s) => s.key === row.key)
      const diff = prior && !existing ? changes(load(prior.id).tree.entries, tree.entries) : []
      return {
        ...row,
        entries: tree.entries,
        existing: !!existing,
        prior: prior?.version,
        diff,
        target: '.playbook/plugins/' + id + '/package/',
      }
    })
    return {
      items,
      token: tokens.issue({
        ticket,
        items: items.map(({ id, name, existing }) => ({ id, name, existing })),
      }),
    }
  }
  function commit(input) {
    const { ticket, items } = tokens.take(input)
    return execute(items, (item) =>
      locked(project, () => {
        const { row, tree, dir } = selected(ticket, item.id)
        const { key, source, path, commit, digest, id } = row
        const parent = root(true),
          dest = join(parent, id)
        if (stat(dest)) {
          load(id)
          return { status: 'skipped' }
        }
        conflict(!item.existing)
        const tmp = fs.mkdtempSync(join(parent, '.pending-'))
        try {
          const target = join(tmp, 'package')
          copyPack({ path: dir, entries: tree.entries }, undefined, target)
          conflict(snapshot(target).digest === digest)
          atomic(
            join(tmp, 'source.json'),
            JSON.stringify({ key, source, path, commit, digest, saved: new Date().toISOString() }),
          )
          atomic(join(tmp, 'notes.json'), JSON.stringify(initialNotes))
          selected(ticket, id)
          moveFree(tmp, dest)
          load(id)
          return { status: 'created' }
        } finally {
          if (stat(tmp)) fs.rmSync(tmp, { recursive: true, force: true })
        }
      }),
    )
  }
  return {
    catalog,
    load,
    actions: { scan, release, preview, commit, cancel: tokens.cancel, list, read, notes },
    source,
    install: pluginInstall(home, load, pluginRunner),
    close() {
      closed = true
      for (const ticket of sessions.keys()) release({ ticket })
    },
  }
}
