import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { library } from './library.mjs'
import { check } from './files.mjs'
import { cleanGitTemps } from './shallow-git.mjs'
import { skillCollection } from './skill-collection.mjs'
import { cleanPluginTemps } from './plugin-packages.mjs'
import { pluginLibrary } from './plugin-library.mjs'
import { skillSync } from './skill-sync.mjs'
import { assetTrash } from './trash.mjs'
import { materialImport } from './material-import.mjs'
import { classification } from './classification.mjs'
import { taskLibrary } from './task-library.mjs'
import { historyActions } from './history-actions.mjs'
import { healthActions } from './health.mjs'
import { snapshotSearch } from './snapshot-search.mjs'
import { skillDocumentSearch } from './skill-document-search.mjs'
import { byteLimit } from '../shared/materials.mjs'

const files = {
  '/': ['../index.html', 'text/html; charset=utf-8'],
  '/main.css': ['../dist/workbench/main.css', 'text/css'],
  '/main.js': ['../dist/workbench/main.js', 'text/javascript'],
}
export function app(root, { home, gitRunner, pluginRunner } = {}) {
  const data = library(root)
  const collection = skillCollection(root, gitRunner)
  const plugins = pluginLibrary(root, { home, gitRunner, pluginRunner })
  const { use, extract, impact, ...sync } = skillSync(root, data, home, collection, plugins)
  const actions = new Map(Object.entries(sync).map(([key, run]) => ['/api/skill-sync/' + key, run]))
  const taskLists = new Map()
  const tasks = taskLibrary(root, data, plugins)
  const history = historyActions(root, data, tasks, impact)
  actions.set('/api/health/check', healthActions(root, data, tasks, sync.status).check)
  for (const [key, run] of Object.entries(history)) actions.set('/api/history/' + key, run)
  for (const [key, run] of Object.entries(tasks)) {
    const routes = key.endsWith('/list') ? taskLists : actions
    routes.set('/api/' + key, run)
  }
  for (const [prefix, group] of [
    ['', plugins.actions],
    ['install/', plugins.install],
    ['extract/', extract],
  ]) {
    for (const [key, run] of Object.entries(group)) actions.set('/api/plugins/' + prefix + key, run)
  }
  const documents = skillDocumentSearch(root)
  const snapshots = snapshotSearch(root)
  const snapshotPath = '/api/search/snapshots'
  const searchPath = '/api/assets/skill-document-search'
  for (const [key, run] of Object.entries(collection.actions))
    actions.set('/api/skill-collection/' + key, run)
  for (const [key, run] of Object.entries(use)) actions.set('/api/skill-collection/use/' + key, run)
  for (const [key, run] of Object.entries(assetTrash(root, data)))
    actions.set('/api/assets/' + key, run)
  for (const [key, run] of Object.entries(materialImport(root, data, home)))
    actions.set('/api/material-import/' + key, run)
  for (const [key, run] of Object.entries(classification(root, data)))
    actions.set('/api/classification/' + key, run)
  const server = createServer(async (req, res) => {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
    )
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    const host = '127.0.0.1:' + req.socket.localPort
    try {
      check(
        req.headers.host === host &&
          (!req.headers.origin || req.headers.origin === 'http://' + host) &&
          !['cross-site', 'same-site'].includes(req.headers['sec-fetch-site']),
        '仅允许本机同源访问',
        403,
      )
      const url = new URL(req.url, 'http://' + host)
      const route = url.pathname
      const draft = route.match(
        /^\/api\/drafts\/([0-9a-f-]+)(?:\/(discard|images)(?:\/([a-z0-9.-]+))?)?$/,
      )
      if (req.method === 'GET') {
        if (route === '/api/drafts') return res.end(JSON.stringify(data.drafts.list()))
        if (draft && !draft[2]) return res.end(JSON.stringify(data.drafts.read(draft[1])))
        if (draft?.[2] === 'images' && draft[3]) {
          const bin = data.drafts.image(draft[1], draft[3])
          res.setHeader('Content-Type', 'image/' + draft[3].split('.').pop())
          return res.end(bin)
        }
        if (route === '/api/library') {
          const unavailable = []
          const result = data.list((path) => unavailable.push(path))
          if (unavailable.length) result.unavailable = unavailable
          return res.end(JSON.stringify(result))
        }
        if (taskLists.has(route))
          return res.end(JSON.stringify(taskLists.get(route)(Object.fromEntries(url.searchParams))))
        if (route === '/api/image') {
          const path = url.searchParams.get('path')
          const bin = data.asset(path)
          res.setHeader(
            'Content-Type',
            'image/' + path.split('.').pop().toLowerCase().replace(/^jpg$/, 'jpeg'),
          )
          return res.end(bin)
        }
        check(Object.hasOwn(files, route), '页面不存在', 404)
        const [file, type] = files[route]
        const content = readFileSync(new URL(file, import.meta.url))
        res.setHeader('Content-Type', type)
        return res.end(content)
      }
      const upload = draft?.[2] === 'images' && !draft[3]
      const discard = draft?.[2] === 'discard' && !draft[3]
      check(
        req.method === 'POST' &&
          (upload ||
            discard ||
            route === searchPath ||
            route === snapshotPath ||
            actions.has(route) ||
            ['/api/save', '/api/drafts', '/api/favorite'].includes(route)),
        '操作不可用',
        404,
      )
      check(
        req.headers.origin === 'http://' + host &&
          (upload
            ? /^image\/(jpeg|png|webp)$/.test(req.headers['content-type'])
            : req.headers['content-type'] === 'application/json'),
        '请求来源无效',
        403,
      )
      const chunks = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        check(size <= byteLimit, '单次保存上限为 4 MiB，请缩减内容或分批处理', 413)
        chunks.push(chunk)
      }
      const bytes = Buffer.concat(chunks)
      if (upload)
        return res.end(
          JSON.stringify(await data.drafts.upload(draft[1], bytes, req.headers['content-type'])),
        )
      let payload
      try {
        payload = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
      } catch {
        check(false, '请求格式错误')
      }
      check(payload && typeof payload === 'object', '请求格式错误')
      if (route === snapshotPath)
        return res.end(JSON.stringify(await snapshots.search(payload, res)))
      if (route === searchPath) return res.end(JSON.stringify(await documents.search(payload, res)))
      if (actions.has(route)) return res.end(JSON.stringify(await actions.get(route)(payload)))
      if (discard) return res.end(JSON.stringify(data.drafts.discard({ ...payload, id: draft[1] })))
      if (route === '/api/drafts') return res.end(JSON.stringify(data.drafts.save(payload)))
      res.end(JSON.stringify(route === '/api/save' ? data.save(payload) : data.favorite(payload)))
    } catch (error) {
      res.statusCode = error.status || (error.code === 'EEXIST' ? 409 : 500)
      res.end(
        JSON.stringify({
          error: error.status ? error.message : '操作失败，请检查文件名、目录权限或文件内容',
        }),
      )
    }
  })
  server.on('close', plugins.close)
  server.on('close', collection.close)
  server.on('close', documents.close)
  server.on('close', snapshots.close)
  return server
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.once('exit', cleanGitTemps)
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => process.exit(0))
  const port = Number(process.env.PORT || 4321)
  process.once('exit', () => cleanPluginTemps())
  app(fileURLToPath(new URL('../../', import.meta.url))).listen(port, '127.0.0.1', () =>
    console.log('My AI Playbook  http://127.0.0.1:' + port),
  )
}
