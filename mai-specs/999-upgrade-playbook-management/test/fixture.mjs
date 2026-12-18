import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { app } from '../../../web/server/main.mjs'

export const repo = fileURLToPath(new URL('../../../', import.meta.url))
export const digest = (value) => createHash('sha256').update(value).digest('hex')
export const read = (name) => fs.readFileSync(name, 'utf8')
export const tinyPNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
)
export const meta = (fields) => '<!-- playbook:v1 ' + JSON.stringify(fields) + ' -->\n'
export const version = () => {
  const base = join(repo, 'web')
  const files = ['server', 'shared', 'src', 'dist/workbench']
    .flatMap((dir) =>
      fs
        .readdirSync(join(base, dir), { recursive: true, withFileTypes: true })
        .filter((x) => x.isFile())
        .map((x) => join(x.parentPath, x.name)),
    )
    .concat(join(base, 'index.html'), join(base, 'package.json'))
    .sort()
  return digest(
    files.map((name) => name.slice(base.length) + ' ' + digest(fs.readFileSync(name))).join('\n'),
  )
}
export async function fixture(run) {
  const root = fs.mkdtempSync(join(tmpdir(), 'playbook-accept-'))
  const file = (name) => join(root, name)
  const put = (name, data) => {
    fs.mkdirSync(dirname(file(name)), { recursive: true })
    fs.writeFileSync(file(name), data)
  }
  const snapshot = (name) => [digest(fs.readFileSync(file(name))), fs.statSync(file(name)).mtimeMs]
  let server
  const stop = async () => {
    if (!server) return
    await new Promise((resolve) => {
      server.close(resolve)
      server.closeAllConnections()
    })
    server = undefined
  }
  const start = async (factory = app, port = 0) => {
    await stop()
    server = factory(root)
    await new Promise((resolve, reject) =>
      server.once('error', reject).listen(port, '127.0.0.1', resolve),
    )
    return 'http://127.0.0.1:' + server.address().port
  }
  try {
    fs.cpSync(join(repo, 'templates'), file('templates'), { recursive: true })
    for (const folder of ['sop/软件研发', 'tools/Codex', 'prompts/学习研究', 'assets'])
      fs.mkdirSync(file(folder), { recursive: true })
    await run({ root, file, put, snapshot, start, stop })
  } finally {
    await stop()
    fs.rmSync(root, { recursive: true, force: true })
  }
}

export function client(origin) {
  return async (route, payload, status = 200, type = 'application/json') => {
    const response = await fetch(
      origin + '/api/' + route,
      payload === undefined
        ? {}
        : {
            method: 'POST',
            headers: { origin, 'content-type': type },
            body: Buffer.isBuffer(payload) ? payload : JSON.stringify(payload),
          },
    )
    const data = response.headers.get('content-type')?.startsWith('image/')
      ? Buffer.from(await response.arrayBuffer())
      : await response.json()
    assert.equal(
      response.status,
      status,
      route + ' → ' + response.status + ' ' + (data.error || ''),
    )
    return data
  }
}
