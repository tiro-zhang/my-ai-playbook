import fs from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { atomic, check, stat, resolve, hash } from './files.mjs'
import { directory, moveFree, snapshot, readChecked, summary } from './trees.mjs'
import { plans, exact, locked, conflict, message } from './operations.mjs'
import { isSlug, skillHeader } from './skill-header.mjs'
import { discover, download, repoName, keyOf, batchLimit } from './github-skills.mjs'

const store = 'open-source-skills'
const digest = (s) => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s)
const json = (data) => JSON.stringify(data, null, 2) + '\n'
function readJSON(dir, name) {
  const file = resolve(dir, [name])
  check(stat(file)?.size <= 16 * 1024 * 1024, '收藏记录缺失或过大')
  const raw = fs.readFileSync(file)
  return { value: JSON.parse(raw), revision: hash(raw) }
}
function validateNotes({ tags, note }) {
  check(
    Array.isArray(tags) &&
      tags.length <= 40 &&
      tags.every((t) => typeof t === 'string' && t.length <= 64) &&
      typeof note === 'string' &&
      note.length <= 8000,
    '标签最多 40 个，每个 64 字，备注最多 8000 字',
  )
}
function record(dir, id) {
  const { value: s, revision: version } = readJSON(dir, 'source.json')
  check(
    s.format === 1 &&
      repoName(s.owner) &&
      repoName(s.repo) &&
      Array.isArray(s.manifest) &&
      !s.error &&
      s.id === id &&
      typeof s.path === 'string' &&
      keyOf(s.owner, s.repo, s.path) === id &&
      isSlug(s.name) &&
      typeof s.commit === 'string' &&
      /^[a-f0-9]{40}$/.test(s.commit) &&
      typeof s.description === 'string' &&
      Array.isArray(s.notices) &&
      s.notices.every((p) => typeof p === 'string') &&
      typeof s.saved === 'string',
    '收藏清单异常',
  )
  const { value: n, revision } = readJSON(dir, 'notes.json')
  validateNotes(n)
  return { ...s, version, revision, tags: n.tags, note: n.note }
}
function inspect(dir, id) {
  const info = record(dir, id)
  const root = directory(dir, ['package'])
  const pack = directory(root, [info.name])
  const tree = snapshot(pack)
  conflict(tree.digest === info.digest, '收藏文件已变化，请核对原件')
  const lic = directory(dir, ['licenses'])
  const licenses = stat(lic) ? snapshot(lic) : null
  conflict((licenses?.digest ?? null) === info.licenseDigest, '许可资料已变化，请核对原件')
  const actual = new Map()
  for (const [prefix, entries] of [
    ['package/' + info.name + '/', tree.entries],
    ['licenses/', licenses?.entries ?? []],
  ]) {
    for (const f of entries) if (f.type === 'file') actual.set(prefix + f.path, f)
  }
  conflict(
    info.manifest.length === actual.size &&
      info.manifest.every((f) => {
        const entry = actual.get(f.path)
        return (
          entry &&
          entry.hash === f.hash &&
          entry.exec === f.exec &&
          entry.size === f.size &&
          actual.delete(f.path)
        )
      }),
    '收藏清单和文件不一致',
  )
  const main = tree.entries.find((e) => e.path === 'SKILL.md' && e.type === 'file')
  check(main, '缺少入口')
  const text = readChecked(join(pack, main.path), main).toString('utf8')
  skillHeader(text, info.name)
  return { root, pack, tree, lic, licenses, info }
}

export function skillCollection(project, gitRunner) {
  const candidates = new Map(),
    confirms = plans()
  function dirOf(id, create = false) {
    check(typeof id === 'string', '收藏标识错误')
    const parts = id.split('/')
    check(
      parts.length === 3 && repoName(parts[0]) && repoName(parts[1]) && digest(parts[2]),
      '收藏标识错误',
    )
    return join(directory(project, [store, ...parts.slice(0, 2)], create), parts[2])
  }
  function local(id) {
    const dir = dirOf(id)
    check(stat(dir)?.isDirectory(), '收藏不存在或包含链接')
    const data = inspect(dir, id)
    const { info, tree } = data
    const stamp = hash(
      JSON.stringify([hash(project), id, info.version, info.revision, tree.version]),
    )
    return { ...data, stamp }
  }
  function source(id, name, version) {
    const { root, info } = local(id)
    conflict(info.version === version && info.name === name, '来源变化，请重新打开收藏')
    return root
  }
  function catalog() {
    const items = []
    function walk(dir, parts) {
      if (!stat(dir)) return
      for (const child of fs.readdirSync(dir)) {
        if (!parts.length && child.startsWith('.pending-')) {
          items.push({ id: [...parts, child].join('/'), error: '存在未完成的收藏，请核对暂存目录' })
          continue
        }
        const next = [...parts, child]
        const id = next.join('/')
        try {
          if (parts.length < 2) {
            check(repoName(child), '来源目录异常')
            walk(directory(dir, [child]), next)
          } else {
            items.push({ id })
          }
        } catch (e) {
          items.push({ id, error: '需核对 · ' + message(e) })
        }
      }
    }
    walk(directory(project, [store]), [])
    return items
  }
  function listing(info, tree) {
    const { manifest, ...view } = info
    return { ...view, ...summary(tree.entries) }
  }
  function list(input) {
    exact(input, [])
    return catalog()
      .map(({ id, error }) => {
        if (error) return { id, error }
        try {
          const { info, tree } = local(id)
          return listing(info, tree)
        } catch (e) {
          return { id, error: '需核对 · ' + message(e) }
        }
      })
      .sort((a, b) => (b.saved || '').localeCompare(a.saved || ''))
  }
  function read(input) {
    exact(input, ['id', 'path', 'license', 'version', 'stamp'])
    const { info, tree, pack, lic, licenses, stamp } = local(input.id)
    if (input.stamp !== undefined)
      conflict(input.stamp === stamp && !input.license, '内容已变化，请重新检索')
    conflict(input.version === info.version)
    const path = input.path ?? 'SKILL.md'
    const item = (input.license ? licenses : tree)?.entries.find(
      (e) => e.path === path && e.type === 'file',
    )
    check(item, '请选择清单内的文件')
    const data = readChecked(resolve(input.license ? lic : pack, path.split('/')), item)
    const text = data.toString('utf8')
    return {
      ...(input.stamp ? { item: listing(info, tree) } : {}),
      entries: tree.entries,
      licenses: licenses?.entries ?? [],
      file: item,
      text: data.includes(0) || !Buffer.from(text).equals(data) ? null : text,
    }
  }
  function notes(input) {
    exact(input, ['id', 'note', 'tags', 'revision', 'version'])
    validateNotes(input)
    return locked(project, () => {
      const { info } = local(input.id)
      conflict(
        info.revision === input.revision && info.version === input.version,
        '备注或来源已变化，请复制修改并重新打开',
      )
      const file = resolve(dirOf(input.id), ['notes.json'])
      const text = json({
        tags: [...new Set(input.tags.map((t) => t.trim()).filter(Boolean))],
        note: input.note,
      })
      atomic(file, text, input.revision)
      return { revision: hash(text) }
    })
  }
  function release({ ticket }) {
    const session = candidates.get(ticket)
    if (session) {
      candidates.delete(ticket)
      clearTimeout(session.timer)
      if (session.current) confirms.cancel({ token: session.current })
      if (!session.busy) session.close()
    }
    return { cancelled: true }
  }
  function close() {
    for (const ticket of candidates.keys()) release({ ticket })
  }
  async function find(input) {
    exact(input, ['url'])
    const session = await discover(input.url, gitRunner)
    const ticket = randomUUID()
    session.timer = setTimeout(() => release({ ticket }), 10 * 60 * 1000).unref()
    candidates.set(ticket, session)
    return { ticket, items: session.rows.map(({ files, licenses, ...r }) => r) }
  }
  function preview(input) {
    exact(input, ['ticket', 'ids', 'previous'])
    const { ticket, ids } = input
    if (input.previous) confirms.take({ token: input.previous })
    const selection = candidates.get(ticket)
    conflict(selection && !selection.busy, '请重新解析 GitHub 链接')
    check(
      Array.isArray(ids) &&
        ids.length > 0 &&
        ids.length <= selection.rows.length &&
        new Set(ids).size === ids.length,
      '请重新选择 Skill',
    )
    const items = ids.map((id) => {
      const row = selection.rows.find((x) => x.id === id)
      check(row && !row.error, '请从本次可用的候选中选择')
      const dir = dirOf(id)
      const old = stat(dir) ? local(id).info : null
      return { ...row, existing: old?.commit }
    })
    check(items.reduce((n, r) => n + r.size, 0) <= batchLimit, '单批超过 64 MiB，请分批收藏')
    if (selection.current) confirms.cancel({ token: selection.current })
    const token = confirms.issue({ items, ticket })
    selection.current = token
    return {
      token,
      items: items.map(({ files, licenses, ...r }) => ({
        ...r,
        entries: files,
        target: store + '/' + r.id + '/package/' + r.name + '/',
      })),
    }
  }
  function publish(item, buffers) {
    const { id, files, licenses, existing, ...details } = item
    const dest = dirOf(id, true)
    conflict(!stat(dest), '已存在该来源，请重新核对')
    const temp = fs.mkdtempSync(join(directory(project, [store]), '.pending-'))
    try {
      const manifest = []
      for (const [i, f] of [...files, ...licenses].entries()) {
        const prefix = i < files.length ? ['package', item.name] : ['licenses']
        const bytes = buffers[i]
        const path = resolve(temp, [...prefix, ...f.path.split('/')], true)
        fs.writeFileSync(path, bytes, { flag: 'wx', mode: 0o644 })
        fs.chmodSync(path, f.exec ? 0o755 : 0o644)
        manifest.push({
          path: [...prefix, f.path].join('/'),
          size: f.size,
          hash: hash(bytes),
          exec: f.exec,
        })
      }
      const tree = snapshot(temp)
      const actual = new Map(tree.entries.filter((e) => e.type === 'file').map((e) => [e.path, e]))
      conflict(
        actual.size === manifest.length &&
          manifest.every(
            (f) => actual.get(f.path)?.hash === f.hash && actual.get(f.path)?.exec === f.exec,
          ),
        '写入校验失败',
      )
      const info = {
        format: 1,
        id,
        ...details,
        saved: new Date().toISOString(),
        manifest,
        digest: snapshot(join(temp, 'package', item.name)).digest,
        licenseDigest: licenses.length ? snapshot(join(temp, 'licenses')).digest : null,
      }
      fs.writeFileSync(join(temp, 'source.json'), json(info), { flag: 'wx' })
      fs.writeFileSync(join(temp, 'notes.json'), json({ tags: [], note: '' }), { flag: 'wx' })
      inspect(temp, id)
      conflict(dirOf(id) === dest)
      moveFree(temp, dest)
      local(id)
    } catch (e) {
      check(
        false,
        message(e) + '。请核对 ' + store + '/' + (stat(temp) ? temp.split('/').at(-1) : id),
        409,
      )
    }
  }
  async function commit(input) {
    const { items, ticket } = confirms.take(input)
    const session = candidates.get(ticket)
    conflict(session && !session.busy, '请重新解析 GitHub 链接')
    session.busy = true
    try {
      const results = []
      for (const item of items) {
        const result = { id: item.id, name: item.name + ' · ' + (item.path || '/') }
        try {
          if (item.existing) {
            conflict(local(item.id).info.commit === item.existing)
            results.push({ ...result, status: 'skipped', warning: '已收藏，保留 ' + item.existing })
            continue
          }
          const buffers = await download(item, session.read)
          locked(project, () => publish(item, buffers))
          results.push({ ...result, status: 'created' })
        } catch (e) {
          results.push({ ...result, status: 'failed', error: message(e) })
        }
      }
      if (results.every((r) => r.status !== 'failed')) release({ ticket })
      return { results }
    } finally {
      session.busy = false
      if (!candidates.has(ticket)) session.close()
    }
  }
  return {
    catalog,
    local,
    source,
    close,
    actions: {
      discover: find,
      release,
      preview,
      commit,
      cancel: confirms.cancel,
      list,
      read,
      notes,
    },
  }
}
