import fs from 'node:fs'
import { randomUUID } from 'node:crypto'
import { check, hash, stat } from './files.mjs'
import { conflict } from './operations.mjs'
import { directory } from './trees.mjs'
import { localRecord, digest } from './local-record.mjs'
import { evidenceDigest, historyDir, onDisk, versionContent } from './version-content.mjs'

const id = (value) => typeof value === 'string' && /^[0-9a-f-]{36}$/.test(value)
const nameOK = (value) => typeof value === 'string' && value.trim() && !/[\x00-\x1f]/.test(value)
const damage = '版本记录不完整，请核对本机历史。'
const sources = [
  '首次保存',
  '正式保存',
  '批量分类',
  '整理入库',
  '文字导入',
  '工具收录',
  '插件提取',
  '开源收藏',
  '手动留版',
  '恢复版本',
  '修改前原件',
  '外部改动',
]
const archived = (path, owner) => hash(JSON.stringify([path, owner]))

function validate(data, libraryId, path) {
  check(
    data.format === 1 &&
      data.libraryId === libraryId &&
      data.path === path &&
      Number.isSafeInteger(data.generation) &&
      data.generation >= 0 &&
      (digest(data.owner) || data.owner === null) &&
      (digest(data.lineage) || data.lineage === null) &&
      Array.isArray(data.versions) &&
      Array.isArray(data.proofs),
    damage,
  )
  const known = new Set()
  for (const v of data.versions) {
    check(
      id(v.id) &&
        !known.has(v.id) &&
        digest(v.digest) &&
        sources.includes(v.source) &&
        Number.isFinite(v.time) &&
        (v.name === undefined || nameOK(v.name)) &&
        (!v.from || known.has(v.from)),
      damage,
    )
    known.add(v.id)
  }
  for (const p of data.proofs)
    check(
      digest(p.content) &&
        digest(p.original) &&
        Number.isFinite(p.time) &&
        (!p.id || known.has(p.id)),
      damage,
    )
  const p = data.pending
  if (p !== undefined)
    check(
      digest(p.digest) &&
        digest(p.owner) &&
        sources.includes(p.source) &&
        (!p.from || known.has(p.from)) &&
        (!p.before || digest(p.before)),
      damage,
    )
}

function event(data, digest, source, from) {
  const previous = data.versions.at(-1)
  if (previous?.digest === digest) return previous
  const item = { id: randomUUID(), time: Date.now(), digest, source, from }
  data.versions.push(item)
  // An explicit verification may predate the first checkpoint of these exact bytes.
  for (const p of data.proofs) if (!p.id && p.original === digest) p.id = item.id
  return item
}

function verify(data, tree) {
  const content = evidenceDigest(tree)
  const last = data.versions.at(-1)
  const version = last?.digest === tree.digest ? last.id : undefined
  data.proofs.push({ id: version, content, original: tree.digest, time: Date.now() })
  data.review = false
}

export function assetHistory(root, generation, notePath) {
  const libraryId = hash(root)
  const content = versionContent(root)
  function formal(path) {
    check(notePath(path)[0] !== 'inbox', '只支持正式个人资产')
  }
  function index(path, owner) {
    formal(path)
    const parts = owner ? ['retired', archived(path, owner)] : ['records', hash(path)]
    return localRecord(root, [historyDir, parts[0], parts[1] + '.json'], '资产历史', (data) =>
      validate(data, libraryId, path),
    )
  }
  function knownPaths() {
    const dir = directory(root, ['.playbook', historyDir, 'records'])
    if (!stat(dir)) return []
    return fs
      .readdirSync(dir)
      .filter((n) => /^[0-9a-f]{64}\.json$/.test(n))
      .map((file) => {
        try {
          const data = localRecord(root, [historyDir, 'records', file], '资产历史', (v) => {
            formal(v.path)
            check(hash(v.path) + '.json' === file, damage)
            validate(v, libraryId, v.path)
          }).read().value
          if (!data.pending && !data.versions.length && !data.proofs.length) return
          return { path: data.path, generation: data.generation, pending: !!data.pending }
        } catch {
          return { error: damage }
        }
      })
      .filter(Boolean)
  }
  function state(path, live) {
    const store = index(path)
    const prior = store.read()
    const current = prior.value
    const gen = generation(path)
    const mismatch =
      !!current && (current.generation !== gen || current.owner !== (live?.owner ?? null))
    const pending = current?.pending
    const interrupted =
      !!pending && (current.owner === (live?.owner ?? null) || pending.owner === live?.owner)
    // An in-place external edit keeps the current owner. For a replacement, permit only
    // a separate read-only comparison to the last checkpoint within this membership.
    const previous =
      mismatch && !pending && live && current?.generation === gen
        ? current.versions.at(-1)
        : undefined
    const data =
      current && (!mismatch || interrupted)
        ? structuredClone(current)
        : {
            format: 1,
            libraryId,
            path,
            generation: gen,
            owner: live?.owner ?? null,
            lineage: live?.owner ?? null,
            versions: [],
            proofs: [],
          }
    const stamp = hash(JSON.stringify([path, gen, live?.version, live?.owner, prior.revision]))
    const ambiguous = !!pending && !interrupted && mismatch
    function write() {
      conflict(!ambiguous, '上次写入尚未完成，原件身份已变化，请核对原件与本机备份。')
      if (mismatch && current?.owner && !current.pending) {
        const previous = index(path, current.owner)
        previous.write(previous.read(), current)
      }
      return store.write(prior, data)
    }
    return { prior, store, data, live, stamp, mismatch, previous, ambiguous, write }
  }
  function open(path, allowUnpublished = false) {
    formal(path)
    const result = state(path, onDisk(root, path, allowUnpublished))
    const { live, data } = result
    conflict(
      live || (data.pending && !data.pending.before && !data.owner && !result.mismatch),
      '原件已移走，请先检查回收站。',
    )
    return result
  }
  function appendBefore(data, live) {
    content.save(live)
    return event(data, live.digest, data.versions.length ? '外部改动' : '修改前原件')
  }
  function rename(path, stamp, selected, name) {
    const { data, write, live, stamp: now } = open(path)
    conflict(now === stamp && !data.pending, '内容已变化或待恢复，请重新读取。')
    check(nameOK(name), '请输入版本名称')
    const current = selected === 'current'
    const v = current
      ? event(data, live.digest, '手动留版')
      : data.versions.find((x) => x.id === selected)
    check(v, '请选择同一资产的版本')
    if (v.name === name.trim()) return
    if (current) {
      content.save(live)
      conflict(onDisk(root, path).version === live.version)
    }
    v.name = name.trim()
    write()
  }

  function settle(data, live) {
    const p = data.pending
    conflict(
      p.owner === live.owner && p.digest === live.digest,
      '发布后的文件与计划不一致，请核对原件与本机历史。',
    )
    content.save(live)
    data.owner = live.owner
    data.lineage ??= live.owner
    data.generation = generation(data.path)
    event(data, p.digest, p.source, p.from)
    if (p.from || (data.proofs.length && data.proofs.at(-1).content !== evidenceDigest(live)))
      data.review = true
    if (p.verified) verify(data, live)
    delete data.pending
  }

  // The caller owns the project lock. Stash all old and proposed bytes before publication.
  // The immutable blobs and pending record survive a crash across separate file writes.
  function prepare(path, before, after, source, { from, verified, stamp } = {}) {
    const s = state(path, before)
    const { data } = s
    conflict(!data.pending && !s.ambiguous, '此资产有未完成的写入，请先到版本历史核对。')
    if (stamp) conflict(stamp === s.stamp, '内容已变化，请重新核对。')
    if (before?.digest === after.digest) {
      if (verified) {
        verify(data, before)
        conflict(onDisk(root, path).version === before.version)
        s.write()
      }
      return null
    }
    if (before) appendBefore(data, before)
    content.save(after)
    conflict(onDisk(root, path, true)?.version === before?.version)
    let journal
    return {
      stage(owner) {
        data.pending = {
          before: before?.digest,
          digest: after.digest,
          source,
          owner,
          from,
          verified,
        }
        journal = s.write()
      },
      finish() {
        try {
          settle(data, onDisk(root, path))
          s.store.write(journal, data)
        } catch {
          throw Object.assign(
            new Error('已写入但回读未能确认历史，请先核对磁盘和版本历史，勿重复提交。'),
            { status: 500, uncertain: true },
          )
        }
      },
      rollback() {
        if (!journal) return
        const live = onDisk(root, path, true)
        conflict(
          live?.digest === before?.digest && live?.owner === before?.owner,
          '操作中断，原件有变动，请核对历史和暂存。',
        )
        const saved = journal.value
        delete saved.pending
        s.store.write(journal, saved)
      },
    }
  }

  function recovery(data, live) {
    const p = data.pending
    if (!p) return
    if (!live && !p.before && !data.owner) return '确认尚未创建'
    if (p.digest === live.digest && p.owner === live.owner) return '完成留版'
    if (p.before === live.digest && data.owner === live.owner) return '确认原件未改'
    return '请核对当前文件和本机备份'
  }
  function recover(path, stamp) {
    const { data, live, stamp: now, store, prior } = open(path, true)
    conflict(now === stamp && data.pending, '操作已变化，请重新核对。')
    const action = recovery(data, live)
    if (action === '完成留版') settle(data, live)
    else if (action === '确认原件未改' || action === '确认尚未创建') delete data.pending
    else conflict(false, action)
    store.write(prior, data)
    return { unpublished: !live }
  }
  // Called only by the trash service after restoring the exact original and checking its version.
  function resume(path) {
    const live = onDisk(root, path)
    const { store, prior } = state(path, live)
    const original =
      prior.value?.owner === live.owner ? prior.value : index(path, live.owner).read().value
    if (!original || original.pending || original.owner !== live.owner) return
    if (prior.value?.owner && prior.value.owner !== live.owner) {
      const previous = index(path, prior.value.owner)
      previous.write(previous.read(), prior.value)
    }
    store.write(prior, { ...original, generation: generation(path) })
  }
  function version(data, live, selected) {
    if (selected === 'current') return live
    const row = data.versions.find((v) => v.id === selected)
    check(row, '版本不存在或属于其他资产')
    return content.get(data.path, row.digest)
  }
  function identity(path, owner) {
    const data = index(path).read().value
    const gen = generation(path)
    conflict(!data?.pending, '个人包有待恢复的写入')
    const original = data && data.generation === gen && data.owner === owner ? data.lineage : owner
    const restored =
      data?.generation === gen && data.owner === owner
        ? data.versions.findLast((v) => v.from)?.id
        : undefined
    return { asset: hash(JSON.stringify([path, gen, original])), restored }
  }
  function readSide(state, id) {
    if (id !== 'previous') return version(state.data, state.live, id)
    check(state.previous, '仅能核对当前路径被替换前的最后留版')
    return content.get(state.data.path, state.previous.digest)
  }
  const hadProof = (path) => !!index(path).read().value?.proofs.length
  return {
    open,
    knownPaths,
    hadProof,
    version,
    readSide,
    prepare,
    rename,
    resume,
    recovery,
    recover,
    identity,
  }
}
