import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { check } from './files.mjs'

const MiB = 1024 * 1024
const validOid = (id) => /^[0-9a-f]{40}$/.test(id)
const pending = new Set()
const packLimit = 256 * MiB
const tooLarge = '仓库压缩包超过 256 MiB，请选择较小的仓库'
function packBytes(dir) {
  const packs = join(dir, 'objects', 'pack')
  return fs
    .readdirSync(packs)
    .reduce(
      (sum, p) => sum + (fs.statSync(join(packs, p), { throwIfNoEntry: false })?.size ?? 0),
      0,
    )
}

// Nothing under the remote tree becomes a working directory, config, hook or argument.
export function runGit(cwd, args, { input, limit = 4 * MiB, timeout = 30000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      'git',
      [
        '-c',
        'credential.helper=',
        '-c',
        'http.followRedirects=false',
        '-c',
        'core.hooksPath=/dev/null',
        '-c',
        'fetch.unpackLimit=1',
        '-c',
        'fetch.fsckObjects=true',
        ...args,
      ],
      {
        cwd,
        detached: process.platform !== 'win32',
        windowsHide: true,
        env: {
          PATH: process.env.PATH,
          HOME: cwd,
          LANG: 'C',
          GIT_CONFIG_NOSYSTEM: '1',
          GIT_CONFIG_GLOBAL: '/dev/null',
          GIT_TERMINAL_PROMPT: '0',
          GIT_ALLOW_PROTOCOL: 'https',
          GIT_NO_REPLACE_OBJECTS: '1',
        },
        stdio: ['pipe', 'pipe', 'ignore'],
      },
    )
    const chunks = []
    let total = 0,
      failure = ''
    function stop(reason) {
      if (failure) return
      failure = reason
      if (!child.pid) return
      try {
        if (process.platform === 'win32') child.kill()
        else process.kill(-child.pid, 'SIGKILL')
      } catch {
        child.kill('SIGKILL')
      }
    }
    const timer = setTimeout(() => stop('Git 操作超时，请检查网络后重试'), timeout)
    const watch =
      args[0] === 'fetch'
        ? setInterval(() => {
            try {
              if (packBytes(cwd) > packLimit) stop(tooLarge)
            } catch (e) {
              if (e.code !== 'ENOENT') stop('无法核对临时目录')
            }
          }, 150)
        : null
    child.stdout.on('data', (chunk) => {
      total += chunk.length
      if (total > limit) stop('Git 返回的内容超过限制，请缩小范围')
      else chunks.push(chunk)
    })
    child.stdin.on('error', () => stop('无法向 Git 发送文件清单'))
    child.stdin.end(input)
    child.once('error', (e) => {
      failure = e.code === 'ENOENT' ? '未找到 Git，请安装 Git 后重启工作台' : '无法启动 Git'
    })
    child.once('close', (code) => {
      clearInterval(watch)
      clearTimeout(timer)
      try {
        check(!failure, failure)
        check(code === 0, '无法读取 GitHub 公开仓库，请核对网络、仓库地址和版本')
        if (args[0] === 'fetch') check(packBytes(cwd) <= packLimit, tooLarge)
        resolve(Buffer.concat(chunks, total))
      } catch (e) {
        reject(e)
      }
    })
  })
}

// Use only an advertised object ID (or an explicit full SHA), never a URL-supplied refspec.
function selectRef(refs, rest) {
  if (!rest.length) return { ref: 'HEAD', folder: '' }
  if (validOid(rest[0])) return { ref: rest[0], folder: rest.slice(1).join('/') }
  const names = new Map()
  for (const line of refs.split('\n')) {
    if (!line) continue
    const [id, key] = line.split('\t')
    if (validOid(id) && key) names.set(key, id)
  }
  const matches = []
  for (let i = 1; i < rest.length; i++) {
    const name = rest.slice(0, i).join('/')
    for (const prefix of ['refs/heads/', 'refs/tags/']) {
      const key = prefix + name
      const ref = names.get(key + '^{}') ?? names.get(key)
      if (ref) matches.push({ ref, folder: rest.slice(i).join('/') })
    }
  }
  check(matches.length === 1, '无法唯一确定版本和目录，请改用完整提交链接')
  return matches[0]
}
function parseTree(buffer) {
  const text = buffer.toString('utf8')
  check(Buffer.from(text).equals(buffer) && text.endsWith('\0'), '目录树不完整或文件名非 UTF-8')
  const lines = text.slice(0, -1).split('\0')
  check(lines.length <= 20000, '目录树超过 20,000 项，无法安全收藏')
  return lines.map((line) => {
    const m = /^([0-7]{6}) (blob|commit|tree) ([0-9a-f]{40}) +(\d+|-)\t([\s\S]+)$/.exec(line)
    check(m, '目录树记录异常')
    return { mode: m[1], type: m[2], sha: m[3], size: Number(m[4]), path: m[5] }
  })
}

async function readBlobs(git, files) {
  if (!files.length) return []
  check(
    files.every((f) => validOid(f.sha)),
    '文件标识无效',
  )
  const input = files.map((f) => f.sha + '\n').join('')
  const limit = files.reduce((sum, f) => sum + f.size + 80, 0)
  const data = await git(['cat-file', '--batch'], { input, limit })
  let pos = 0
  const bytes = files.map((f) => {
    const nl = data.indexOf(10, pos)
    check(
      nl !== -1 && data.toString('ascii', pos, nl) === f.sha + ' blob ' + f.size,
      '未取得完整文件 · ' + f.path,
    )
    const start = nl + 1
    pos = start + f.size + 1
    check(data[pos - 1] === 10, '文件长度异常 · ' + f.path)
    return data.subarray(start, pos - 1)
  })
  check(pos === data.length, '文件清单与内容不一致')
  return bytes
}

function remove(dir) {
  if (!pending.has(dir)) return
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 2 })
    pending.delete(dir)
  } catch {
    // Keep the path for a last cleanup attempt when the server exits.
    console.warn('无法清理 Git 临时目录，请检查系统临时目录中的 ' + dir.split('/').at(-1))
  }
}
export function cleanGitTemps() {
  for (const dir of pending) remove(dir)
}

export async function openRepository({ owner, repo, rest }, run = runGit) {
  check(pending.size < 6, '打开的仓库过多，请先关闭其他收藏窗口')
  const remote = 'https://github.com/' + owner + '/' + repo + '.git'
  const dir = fs.mkdtempSync(join(tmpdir(), 'playbook-shallow-'))
  pending.add(dir)
  const git = (args, options) => run(dir, args, options)
  try {
    await git(['init', '--bare', '--quiet', '--template=', '.'])
    const refs =
      rest.length && !validOid(rest[0])
        ? (await git(['ls-remote', '--heads', '--tags', remote])).toString('utf8')
        : ''
    const { ref, folder } = selectRef(refs, rest)
    // Equivalent to a depth-one bare clone, also works for a URL pinned to a commit.
    await git(
      [
        'fetch',
        '--quiet',
        '--depth=1',
        '--no-tags',
        '--no-recurse-submodules',
        '--no-auto-maintenance',
        remote,
        ref,
      ],
      { timeout: 120000 },
    )
    const commit = (await git(['rev-parse', '--verify', 'FETCH_HEAD^{commit}'])).toString().trim()
    check(validOid(commit) && (ref === 'HEAD' || commit === ref), '提交不匹配，请重新核对')
    const tree = parseTree(
      await git(['ls-tree', '-r', '-t', '-z', '-l', commit], { limit: 16 * MiB }),
    )
    return {
      commit,
      folder,
      tree,
      read: (files) => readBlobs(git, files),
      close: () => remove(dir),
    }
  } catch (e) {
    remove(dir)
    throw e
  }
}
