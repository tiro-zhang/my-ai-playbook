import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { library } from '../server/library.mjs'
import { skillSync } from '../server/skill-sync.mjs'
import { app } from '../server/main.mjs'

export function write(path, data, mode = 0o644) {
  fs.mkdirSync(dirname(path), { recursive: true })
  fs.writeFileSync(path, data, { mode })
}
export function fileList(dir) {
  if (!fs.existsSync(dir)) return null
  const files = {}
  function walk(path) {
    const target = join(dir, path)
    const info = fs.lstatSync(target)
    if (info.isDirectory()) {
      files[path] = 'dir'
      for (const f of fs.readdirSync(target)) walk(join(path, f))
    } else if (info.isSymbolicLink()) files[path] = ['link', fs.readlinkSync(target)]
    else files[path] = [info.mode & 0o111, fs.readFileSync(target).toString('hex')]
  }
  walk('')
  return files
}
export const header = (name, body = '# 虚构示例\n') =>
  '---\nname: ' + name + '\ndescription: >-\n  本地\n  样例\nextra: [yes, no]\n---\n' + body
export function fixture(t, gitRunner) {
  const base = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), 'playbook-pack-')))
  const root = join(base, 'book'),
    home = join(base, 'home')
  fs.mkdirSync(home)
  fs.cpSync(new URL('../../templates', import.meta.url), join(root, 'templates'), {
    recursive: true,
  })
  const areas = {
    library: join(root, 'skills'),
    project: join(root, '.agents/skills'),
    codex: join(home, '.codex/skills'),
    agents: join(home, '.agents/skills'),
  }
  const db = library(root)
  const sync = skillSync(root, db, home)
  const pack = (source, name, body) => {
    const dir = join(areas[source], name)
    write(join(dir, 'SKILL.md'), header(name, body))
    return dir
  }
  const full = (source, name) => {
    const dir = pack(source, name, '# 样例\n\n[文档](references/start.md)\n')
    write(join(dir, 'agents/openai.yaml'), 'config: value')
    write(join(dir, 'scripts/run.sh'), '#!/bin/sh\ntouch "' + join(base, 'executed') + '"\n', 0o755)
    write(join(dir, 'scripts/data.sh'), 'disabled')
    write(join(dir, 'assets/pixel.bin'), Buffer.from([0, 1, 255, 3]))
    write(join(dir, 'references/start.md'), '说明')
    write(join(dir, '.hidden'), 'hidden')
    write(join(dir, 'evals/fixtures/mock/SKILL.md'), header('mock'))
    fs.mkdirSync(join(dir, 'empty'))
    return dir
  }
  const server = app(root, { home, gitRunner })
  const listen = async () => {
    await new Promise((resolve, reject) =>
      server.on('error', reject).listen(0, '127.0.0.1', resolve),
    )
    return 'http://127.0.0.1:' + server.address().port
  }
  const cleanup = () => {
    server.close()
    fs.rmSync(base, { recursive: true, force: true })
  }
  t?.after(cleanup)
  return { base, root, home, areas, db, pack, full, sync, listen, cleanup }
}
export const item = (name, root = 'codex', overwrite = false) => ({ root, name, overwrite })
export const incoming = (...items) => ({ direction: 'import', items })
export const outgoing = (target, ...items) => ({ direction: 'export', target, items })
export function apply(api, payload) {
  const { token } = api.preview(payload)
  return api.commit({ token }).results
}
export const post = (base, route, data, origin = base) =>
  fetch(base + '/api/' + route, {
    method: 'POST',
    body: JSON.stringify(data),
    headers: { origin, 'content-type': 'application/json' },
  })
