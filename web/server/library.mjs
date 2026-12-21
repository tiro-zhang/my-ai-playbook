import fs from 'node:fs'
import { hash, stat, resolve, atomic, check, fileIdentity } from './files.mjs'
import { reuse } from './reuse.mjs'
import { assetHistory } from './asset-history.mjs'
import { diskOwner, onDisk, withEntry } from './version-content.mjs'
import { draftStore } from './drafts.mjs'
import { inspect, publishLinks } from '../shared/markdown.mjs'
import { dirname, join } from 'node:path'
import { locked, conflict } from './operations.mjs'
import { skillHeader } from './skill-header.mjs'
import { areas, templates, isMaterial, configName, renameHint } from '../shared/materials.mjs'
import { directory, uniqueName, snapshot } from './trees.mjs'

function segments(name) {
  check(typeof name === 'string', '缺少文件路径')
  const parts = name.split('/')
  check(
    parts.every(
      (p) => p && !p.startsWith('.') && p === p.trim() && !/[\\:*?"<>|\x00-\x1f]/.test(p),
    ),
    '无效的文件路径或标题',
  )
  return parts
}

export function notePath(name) {
  const parts = segments(name)
  const [area, slug, filename] = parts
  if (isMaterial(area)) check(!configName.test(parts.at(-1)), renameHint)
  check(
    areas.includes(area) && parts.length >= 2 && /\.md$/.test(name) && !/\.local\.md$/i.test(name),
    '只能操作资料目录内的 Markdown 文件',
  )
  if (area === 'skills')
    check(
      parts.length === 3 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) && filename === 'SKILL.md',
      '请使用小写英文、数字和连字符作为 Skill 标识',
    )
  return parts
}

// This check is read-only. Creation repeats it under the same lock as ordinary saves.
export function availableMaterial(root, path) {
  const parts = notePath(path)
  check(isMaterial(parts[0]), '请选择规则或上下文')
  let parent = directory(root)
  for (const part of parts.slice(0, -1)) {
    uniqueName(parent, part, 409)
    if (!stat(join(parent, part))) return
    parent = directory(parent, [part])
  }
  uniqueName(parent, parts.at(-1), 409)
  conflict(!stat(join(root, ...parts)), '同名文件已存在，请修改名称')
}

export function library(root) {
  const drafts = draftStore(root)
  function readLocal(name, fallback) {
    const location = '.playbook'
    if (!stat(join(root, location))) return fallback
    const file = resolve(root, [location, name])
    return stat(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : fallback
  }
  function writeLocal(name, value) {
    const file = resolve(root, ['.playbook', name], true)
    atomic(file, JSON.stringify(value), stat(file) && hash(fs.readFileSync(file)))
  }
  const generations = () => readLocal('generations.json', {})
  const generation = (path) => generations()[path] ?? 0
  const history = assetHistory(root, generation, notePath)
  function revisionFor(path, digest, versions = generations()) {
    const value = versions[path]
    const entry = value ? hash(value + ':' + digest) : digest
    const update = path.startsWith('skills/') && versions[dirname(path)]
    return update ? hash('package:' + update + ':' + entry) : entry
  }

  // Package replacement invalidates open editors even when only resources changed.
  // Use a directory key so the entry's browsing identity remains the same.
  function packageUpdated(path, prior) {
    const dates = readLocal('created.json', {})
    if (!dates[path]) {
      dates[path] = prior.birthtimeMs || prior.mtimeMs
      writeLocal('created.json', dates)
    }
    const values = generations()
    const folder = dirname(path)
    values[folder] = (values[folder] ?? 0) + 1
    writeLocal('generations.json', values)
  }

  // Called under the project write lock. The journal retains originals until this succeeds.
  function membership(path, previous, restore = false) {
    const values = generations()
    const dates = readLocal('created.json', {})
    const favorites = new Set(readLocal('favorites.json', []))
    if (restore && previous.favorite) favorites.add(path)
    else favorites.delete(path)
    if (restore) dates[path] = previous.created
    else delete dates[path]
    values[path] = (values[path] ?? 0) + 1
    writeLocal('generations.json', values)
    writeLocal('created.json', dates)
    writeLocal('favorites.json', [...favorites])
  }
  function resetIfReused(path) {
    // A crash may leave the original in trash before its generation could advance.
    // In a library with trash, never let an absent path inherit a previous identity.
    if (!path.startsWith('inbox/') && (generation(path) || stat(join(root, '.playbook', 'trash'))))
      membership(path)
  }
  function list(unavailable) {
    const dates = readLocal('created.json', {})
    const versions = generations()
    const notes = [],
      folders = {},
      models = {}
    function scan(area, dir) {
      let entries
      try {
        if (!stat(join(root, dir))?.isDirectory()) return
        entries = fs.readdirSync(join(root, dir), { withFileTypes: true })
      } catch (error) {
        if (!unavailable) throw error
        unavailable(dir)
        return
      }
      for (const item of entries) {
        if (item.name.startsWith('.') || item.isSymbolicLink()) continue
        const path = dir + '/' + item.name
        if (item.isDirectory()) {
          if (dir === area) folders[area].push(item.name)
          if (area !== 'skills' || dir === area) scan(area, path)
        } else if (item.isFile() && path.endsWith('.md')) {
          try {
            notePath(path)
          } catch {
            continue
          }
          const file = join(root, path)
          let info, content
          try {
            info = stat(file)
            if (!info?.isFile() || info.nlink !== 1) continue
            content = fs.readFileSync(file, 'utf8')
          } catch (error) {
            if (!unavailable) throw error
            unavailable(path)
            continue
          }
          const metadata = inspect(path, content)
          const revision = revisionFor(path, hash(content), versions)
          if (area === 'skills') {
            // Old, malformed entries remain readable and can still be repaired in the editor.
            try {
              metadata.description = skillHeader(content, path.split('/')[1])
            } catch {}
          }
          notes.push({
            path,
            info: metadata,
            reuse: reuse(area, content),
            content,
            revision,
            // Also invalidate saved references when an identical file replaces the original.
            copyRevision:
              area !== 'inbox'
                ? hash([revision, info.dev, info.ino, info.ctimeMs, info.mtimeMs].join(':'))
                : undefined,
            generation: versions[path] ?? 0,
            updated: info.mtimeMs,
            created: dates[path] ?? (info.birthtimeMs || info.mtimeMs),
          })
        }
      }
    }
    for (const area of areas) {
      folders[area] = []
      scan(area, area)
    }
    for (const [area, name] of Object.entries(templates)) {
      const file = resolve(root, ['templates', name + '.md'])
      // An older book may still have only the six original templates. The editor can
      // generate a material from form fields without writing missing templates.
      if (isMaterial(area) && !stat(file)) continue
      models[name] = fs.readFileSync(file, 'utf8')
    }
    const present = new Set(notes.map((n) => n.path))
    return {
      libraryId: hash(root),
      notes: notes.sort((a, b) => b.updated - a.updated),
      folders,
      templates: models,
      favorites: readLocal('favorites.json', []).filter((p) => present.has(p)),
    }
  }
  function rememberCreated(path, previous) {
    const dates = readLocal('created.json', {})
    if (previous && !dates[path]) {
      dates[path] = previous.birthtimeMs || previous.mtimeMs
      writeLocal('created.json', dates)
    } else if (!previous && dates[path]) {
      delete dates[path]
      writeLocal('created.json', dates)
    }
  }
  // The caller already holds the project write lock. Keep the file and its history in sync.
  function writeEntry(path, file, previous, before, after, output, reason, options) {
    const tx = history.prepare(path, before, after, reason, options)
    if (!tx) return
    const digest = before?.entries.find((e) => e.path === before.entry)?.hash
    try {
      rememberCreated(path, previous)
      atomic(file, output, digest, fileIdentity(previous), {
        exec: after.entries.find((e) => e.path === after.entry).exec,
        prepared: (temp) =>
          tx.stage(diskOwner(path.startsWith('skills/') ? stat(dirname(file)) : temp)),
      })
    } catch (e) {
      tx.rollback()
      throw e
    }
    tx.finish()
  }
  function restoreFile(path, before, after, options) {
    const file = resolve(root, notePath(path))
    const previous = stat(file)
    conflict(!before.skill && onDisk(root, path).version === before.version)
    writeEntry(
      path,
      file,
      previous,
      before,
      after,
      after.read(after.entries[0]),
      '恢复版本',
      options,
    )
  }

  function save({ path, content, revision, draft, verification }, identity, reason) {
    const parts = notePath(path)
    check(typeof content === 'string' && content.trim(), '内容不能为空')
    if (isMaterial(parts[0]) && !revision) availableMaterial(root, path)
    if (parts[0] === 'skills') skillHeader(content, parts[1])
    const source = draft && drafts.requireVersion(draft).fields.source
    if (source) {
      const origin = notePath(source.path)
      check(origin[0] === 'inbox' && parts[0] !== 'inbox', '请核对整理来源和目标')
      const original = resolve(root, origin, false, 409)
      check(
        stat(original) && hash(fs.readFileSync(original)) === source.revision,
        '原记录已移走或更新，请重新核对原文。',
        409,
      )
      check(inspect(path, content).sources.includes(source.path), '请保留独立的收件箱原文链接')
    }
    const file = resolve(root, parts, !revision, 409)
    const previous = stat(file)
    const formal = parts[0] !== 'inbox'
    if (verification !== undefined) {
      check(
        formal &&
          verification?.libraryId === hash(root) &&
          (!revision || (typeof verification.stamp === 'string' && verification.stamp)) &&
          inspect(path, content).state === '已验证',
        '请核对本次验证内容',
      )
    }
    if (identity) conflict(fileIdentity(previous) === identity, '原文件已替换，请重新核对')
    const digest = previous && hash(fs.readFileSync(file))
    check(
      revision ? previous && revisionFor(path, digest) === revision : !previous,
      revision ? '文件已被修改或移走，请保留草稿' : '已存在同名文件，请换个标题',
      409,
    )
    const published = []
    try {
      const output = identity
        ? content
        : publishLinks(path, content, (name) => {
            check(draft, '请先恢复图片所属的草稿')
            const saved = drafts.publish(draft.id, name)
            published.push(saved)
            return saved
          })
      if (!previous) resetIfReused(path)
      if (!formal) {
        rememberCreated(path, previous)
        atomic(file, output, digest, identity)
      } else {
        const before = onDisk(root, path, true)
        conflict(
          !!before === !!previous &&
            (!before || before.entries.find((e) => e.path === before.entry)?.hash === digest),
        )
        const after = withEntry(before, path, output)
        const origin =
          reason ||
          (identity ? '批量分类' : source ? '整理入库' : previous ? '正式保存' : '首次保存')
        writeEntry(path, file, previous, before, after, output, origin, {
          verified: !!verification,
          stamp: verification?.stamp,
        })
      }
      const result = { path, revision: revisionFor(path, hash(output)) }
      if (draft) {
        try {
          drafts.discard(draft)
        } catch {
          result.warning = '已保存，草稿未能清理，请检查本地暂存目录'
        }
      }
      return result
    } catch (e) {
      if (published.length)
        check(
          false,
          (e.status ? e.message : '正文保存失败') +
            '，重试会复用附件，若放弃请检查 ' +
            published.join('、'),
          e.status || 500,
        )
      throw e
    }
  }
  function favorite({ path, active, revision }) {
    const file = resolve(root, notePath(path))
    check(stat(file) && typeof active === 'boolean', '找不到条目')
    if (revision !== undefined)
      conflict(revisionFor(path, hash(fs.readFileSync(file))) === revision)
    const favorites = new Set(readLocal('favorites.json', []))
    if (active) favorites.add(path)
    else favorites.delete(path)
    writeLocal('favorites.json', [...favorites])
    return [...favorites]
  }
  function asset(path) {
    const parts = segments(path)
    check(parts[0] === 'assets' && /\.(png|jpg|jpeg|webp|gif)$/i.test(path), '图片不可用')
    return fs.readFileSync(resolve(root, parts))
  }
  return {
    list,
    revisionFor,
    // Only classification calls this inside its own per-item write lock.
    saveClassification: ({ path, content, revision, identity }) => {
      check(identity && revision, '请重新核对原文件')
      return save({ path, content, revision }, identity)
    },
    save: (input) => locked(root, () => save(input)),
    createMaterial: (path, content, verifySource) =>
      locked(root, () => {
        check(isMaterial(notePath(path)[0]), '只能收录规则或上下文')
        verifySource()
        save({ path, content }, undefined, '文字导入')
        try {
          const file = resolve(root, notePath(path))
          if (snapshot(file, path).entries[0].hash === hash(content))
            return { status: 'created', path }
        } catch {}
        check(false, '已写入但回读不一致，请先核对库内文件再重试')
      }),
    favorite: (input) => locked(root, () => favorite(input)),
    asset,
    drafts,
    history,
    restoreFile,
    generation,
    membership,
    resetIfReused,
    packageUpdated,
  }
}
