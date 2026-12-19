import { openRepository } from './shallow-git.mjs'
import { createHash } from 'node:crypto'
import { check, hash } from './files.mjs'
import { component } from './trees.mjs'
import { skillHeader, parseHeader } from './skill-header.mjs'
import { message } from './operations.mjs'

const MiB = 1024 * 1024
export const batchLimit = 64 * MiB
const oid = (s) => typeof s === 'string' && /^[a-f0-9]{40}$/.test(s)
export const repoName = (s) =>
  typeof s === 'string' && /^[a-z0-9_.-]{1,100}$/.test(s) && !['.', '..', '.git'].includes(s)
export const keyOf = (owner, repo, path) => owner + '/' + repo + '/' + hash(path)

function link(url) {
  const bad = '请粘贴 GitHub 公开仓库或具体目录的 HTTPS 链接'
  check(
    typeof url === 'string' && url.length < 2048 && /^https:\/\/github\.com\/[^?#\\\s]+$/.test(url),
    bad,
  )
  let parts
  try {
    parts = url
      .slice('https://github.com/'.length)
      .replace(/\/$/, '')
      .split('/')
      .map((s) => component(decodeURIComponent(s)))
  } catch {
    check(false, bad)
  }
  const [owner, repo, tree, ...rest] = parts
  check(
    owner &&
      repo &&
      repoName(owner.toLowerCase()) &&
      repoName(repo.toLowerCase().replace(/\.git$/, '')) &&
      /^[a-z0-9-]+$/i.test(owner) &&
      (!tree || (tree === 'tree' && rest.length >= 2 && rest.length <= 32)),
    bad,
  )
  return { owner: owner.toLowerCase(), repo: repo.toLowerCase().replace(/\.git$/, ''), rest }
}
function verifyPath(path) {
  check(
    typeof path === 'string' && path.length < 1024 && path.split('/').length <= 64,
    '目录过深或路径过长',
  )
  for (const p of path.split('/')) {
    component(p)
    check(
      !/^\.git[ .]*$/i.test(p) && !p.includes(':') && Buffer.byteLength(p) <= 255,
      '不支持该路径 · ' + path,
    )
  }
}
function file(entry, path) {
  verifyPath(path)
  check(
    entry.type === 'blob' && ['100644', '100755'].includes(entry.mode) && oid(entry.sha),
    '不支持链接、子模块或特殊文件 · ' + path,
  )
  check(
    Number.isSafeInteger(entry.size) && entry.size >= 0 && entry.size <= 8 * MiB,
    '文件缺失或超过 8 MiB · ' + path,
  )
  return {
    type: 'file',
    path,
    sha: entry.sha,
    size: entry.size,
    exec: entry.mode === '100755' ? 0o111 : 0,
  }
}
function verifyBlob(bytes, f) {
  const id = createHash('sha1')
    .update('blob ' + bytes.length + '\0')
    .update(bytes)
    .digest('hex')
  check(bytes.length === f.size && id === f.sha, '文件校验失败 · ' + f.path)
  check(
    !bytes.subarray(0, 80).toString().startsWith('version https://git-lfs.github.com/spec/'),
    '缺少 LFS 文件实体 · ' + f.path,
  )
  return bytes
}
const license = (path) =>
  /^(license|licence|copying|notice)([._-].*)?$/i.test(path.split('/').at(-1))
function filesFor(rows, folder) {
  const prefix = folder ? folder + '/' : ''
  const files = [],
    licenses = [],
    seen = new Set()
  let size = 0
  for (const e of rows) {
    const inside = e.path.startsWith(prefix)
    const parent = e.path.split('/').slice(0, -1).join('/')
    if (!inside && !(license(e.path) && (!parent || folder.startsWith(parent + '/')))) continue
    const path = inside ? e.path.slice(prefix.length) : e.path
    verifyPath(path)
    const key = (inside ? 'p/' : 'l/') + path.normalize('NFC').toLowerCase()
    check(!seen.has(key), '存在同名文件冲突 · ' + path)
    seen.add(key)
    if (e.type === 'tree') continue
    const f = file(e, path)
    size += f.size
    check(size <= 32 * MiB, '单包超过 32 MiB')
    if (inside) files.push(f)
    else licenses.push(f)
  }
  return {
    files,
    licenses,
    size,
    licenseSize: licenses.reduce((n, f) => n + f.size, 0),
    count: files.length,
    notices: [
      ...files.filter((f) => license(f.path)).map((f) => prefix + f.path),
      ...licenses.map((f) => f.path),
    ],
  }
}

export async function discover(url, runGit) {
  const source = link(url)
  const repo = await openRepository(source, runGit)
  try {
    const rows = await candidates(source, repo)
    return { rows, read: repo.read, close: repo.close }
  } catch (e) {
    repo.close()
    throw e
  }
}

async function candidates({ owner, repo }, { commit, folder, tree: rows, read }) {
  const entries = rows
    .filter((e) => e.path === 'SKILL.md' || e.path.endsWith('/SKILL.md'))
    .filter((e) => !folder || e.path === folder + '/SKILL.md')
  check(entries.length > 0, folder ? '指定目录缺少 SKILL.md，请核对路径' : '未找到 SKILL.md')
  check(entries.length <= 100, '候选入口超过 100 个，请粘贴具体目录链接')
  check(
    entries.reduce((n, e) => n + (e.size || 0), 0) <= batchLimit,
    '候选文件过大，请粘贴具体目录链接',
  )
  const valid = entries.filter(
    (e) => e.type === 'blob' && ['100644', '100755'].includes(e.mode) && e.size <= MiB,
  )
  const content = await read(valid)
  const byEntry = new Map(valid.map((e, index) => [e, content[index]]))
  const headers = entries.map((e) => {
    const path = e.path.split('/').slice(0, -1).join('/')
    try {
      const main = file(e, e.path)
      check(main.size <= MiB, 'SKILL.md 超过 1 MiB')
      const bytes = verifyBlob(byEntry.get(e), main)
      const text = bytes.toString('utf8')
      check(Buffer.from(text).equals(bytes), '入口须为 UTF-8 文本')
      const name = path ? path.split('/').at(-1) : parseHeader(text)?.name
      const description = skillHeader(text, name, '')
      check(!text.includes('\0'), '入口须为 UTF-8 文本')
      return { path, name, description: description.slice(0, 600) }
    } catch (err) {
      return { path, error: message(err) }
    }
  })
  return headers
    .filter(
      (h) =>
        !headers.some(
          (p) => !p.error && p.path !== h.path && (!p.path || h.path.startsWith(p.path + '/')),
        ),
    )
    .map((h) => {
      const id = keyOf(owner, repo, h.path)
      const item = { ...h, owner, repo, commit, id }
      if (h.error) return item
      try {
        return { ...item, ...filesFor(rows, h.path) }
      } catch (e) {
        return { ...item, error: message(e) }
      }
    })
}

export async function download(item, read) {
  const files = [...item.files, ...item.licenses]
  const buffers = await read(files)
  return files.map((f, i) => verifyBlob(buffers[i], f))
}

// Both collection flows use the same public repository and Git object checks.
export { link as githubSource, file as gitFile, verifyBlob }
