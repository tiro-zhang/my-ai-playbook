import fs from 'node:fs'
import { join, dirname } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
export const hash = (content) => createHash('sha256').update(content).digest('hex')
export const stat = (file) => fs.lstatSync(file, { throwIfNoEntry: false })
export function check(ok, message, status = 400) {
  if (!ok) throw Object.assign(new Error(message), { status })
}

// Never follow symlinks, including intermediate directories and preference files.
export function resolve(root, parts, create = false, missingStatus = 400) {
  let file = root
  for (const [i, part] of parts.entries()) {
    file = join(file, part)
    let s = stat(file)
    if (i < parts.length - 1) {
      if (!s && create) {
        fs.mkdirSync(file, { mode: 0o700 })
        s = stat(file)
      }
      check(s, missingStatus === 409 ? '文件已移走，请保留草稿' : '目标目录不可用', missingStatus)
      check(s.isDirectory(), '目标目录不可用')
    } else if (s) check(s.isFile() && s.nlink === 1, '无法访问链接文件')
  }
  return file
}

export const fileIdentity = (s) =>
  s && [s.dev, s.ino, s.mode, s.nlink, s.size, s.mtimeMs, s.ctimeMs].join(':')

export function atomic(file, text, revision, identity, { prepared, exec } = {}) {
  const current = stat(file)
  check(
    revision ? !!current : !current,
    revision ? '文件已移走，请保留草稿并刷新' : '已存在同名文件，请换个标题',
    409,
  )
  const temp = join(dirname(file), '.' + randomUUID() + '.tmp')
  try {
    fs.writeFileSync(temp, text, { flag: 'wx', mode: current?.mode ?? 0o600 })
    if (exec !== undefined) {
      const mode = stat(temp).mode
      if ((mode & 0o111) !== exec) fs.chmodSync(temp, (mode & 0o666) | exec)
    }
    if (prepared) prepared(stat(temp))
    if (revision) {
      if (identity) check(fileIdentity(stat(file)) === identity, '原文件已替换，请重新核对', 409)
      check(
        hash(fs.readFileSync(file)) === revision,
        '文件已被修改。请复制草稿，刷新后再合并更改。',
        409,
      )
      fs.renameSync(temp, file)
    } else {
      fs.linkSync(temp, file)
    }
  } finally {
    if (stat(temp)) fs.unlinkSync(temp)
  }
}
