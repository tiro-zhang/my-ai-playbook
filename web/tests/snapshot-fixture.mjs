import assert from 'node:assert/strict'
import { join } from 'node:path'
import { fixture, write, post, header } from './transfer-fixture.mjs'
import { github, url } from './github-fixture.mjs'
import { pluginLibrary } from '../server/plugin-library.mjs'
import { skillCollection } from '../server/skill-collection.mjs'

export function snapshots(t) {
  const gh = github()
  const f = fixture(t, gh.run)
  const lib = pluginLibrary(f.root, { home: f.home })
  const store = skillCollection(f.root, gh.run)
  const api = lib.actions
  const cleanup = () => {
    lib.close()
    store.close()
    f.cleanup()
  }
  t?.after(() => {
    lib.close()
    store.close()
  })
  function plugin(name, version = '1.0', fields = {}, source = 'example', slot = version) {
    const dir = join(f.home, '.codex/plugins/cache', source, name, slot)
    write(join(dir, 'plugin.json'), JSON.stringify({ name, version, ...fields }))
    return dir
  }
  async function save() {
    const { items, ticket, errors } = await api.scan({ tools: ['codex'] })
    assert.deepEqual(errors, [])
    const { token } = api.preview({ ticket, ids: items.map((x) => x.id) })
    assert.ok(api.commit({ token }).results.every((x) => ['created', 'skipped'].includes(x.status)))
    api.release({ ticket })
    return api.list({}).items
  }
  async function collect(...paths) {
    const a = store.actions
    const { items, ticket } = await a.discover({ url })
    const { token } = await a.preview({
      ticket,
      ids: items.filter((i) => paths.includes(i.path)).map((i) => i.id),
    })
    const { results } = await a.commit({ token })
    assert.ok(results.length && results.every((r) => r.status === 'created'))
    gh.offline = true
    return a.list({})
  }
  const location = (row) => join(f.root, '.playbook/plugins', row.id, 'package')
  async function searcher() {
    const base = await f.listen()
    const libraryId = f.db.list().libraryId
    const lookup = (query, opts = {}, origin) =>
      post(base, 'search/snapshots', { libraryId, source: 'plugins', query, ...opts }, origin)
    const search = async (query, opts) => {
      const response = await lookup(query, opts)
      const result = await response.json()
      assert.equal(response.status, 200, JSON.stringify(result).slice(0, 180))
      return result
    }
    return { base, libraryId, lookup, search }
  }
  return {
    ...f,
    gh,
    api,
    collection: store.actions,
    plugin,
    save,
    collect,
    location,
    searcher,
    cleanup,
  }
}

export function story(dir) {
  write(join(dir, 'README.md'), '# 公共说明\n\n负片冲洗')
  write(
    join(dir, 'skills/treatment/SKILL.md'),
    header('treatment', '## 开始\n\n影像风格').replace('本地', '甲'.repeat(330) + '分镜描述 视频'),
  )
  write(join(dir, 'skills/sound/SKILL.md'), header('sound', '## 画面\n\n分镜正文'))
  write(join(dir, 'skills/camera/SKILL.md'), header('camera', '摄影机位'))
  write(join(dir, 'skills/camera/one/guide.md'), '# 说明\n\n禁止多分镜剪辑')
  write(
    join(dir, 'skills/camera/two/guide.md'),
    '# 说明\n\n镜头\n\n# 说明\n\n' + '禁止多分镜剪辑\n'.repeat(15),
  )
  write(join(dir, 'skills/treatment/references/brief.TXT'), 'C++ {{镜头}}')
}
