// Run as a regular local user. Only chmod directories under the throwaway root.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { crc32 } from 'node:zlib'
import { client, fixture, read, tinyPNG, version } from './fixture.mjs'

function sizedPNG(length) {
  // A valid PNG ancillary chunk lets us test 4 MiB exactly without huge dimensions.
  const chunk = Buffer.alloc(length - tinyPNG.length)
  chunk.writeUInt32BE(chunk.length - 12)
  chunk.write('puNk', 4)
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4)
  return Buffer.concat([tinyPNG.subarray(0, -12), chunk, tinyPNG.subarray(-12)])
}

console.log('Recovery. Current web digest', version())
await fixture(async ({ file, put, snapshot, start }) => {
  const path = 'sop/软件研发/已有文档.md'
  const original = '# 已有文档\n\n![原图](../../assets/已有附件.png)\n'
  put(path, original)
  put('assets/已有附件.png', tinyPNG)
  const before = snapshot(path)
  const other = snapshot('assets/已有附件.png')
  let origin = await start()
  let api = client(origin)
  const revision = (await api('library')).notes.find((n) => n.path === path).revision
  const fields = { category: 'sop', name: '已有文档', text: original }
  const first = await api('drafts', { fields })
  const second = await api('drafts', { fields: { ...fields, name: '另一份' } })
  const upload = 'drafts/' + first.id + '/images'
  const limit = 4 * 1024 * 1024
  await api(upload, sizedPNG(limit), 200, 'image/png')
  await api(upload, sizedPNG(limit + 1), 413, 'image/png')
  await api(upload, tinyPNG, 400, 'image/webp')
  await api(upload, tinyPNG.subarray(0, 32), 400, 'image/png')
  const { name } = await api(upload, tinyPNG, 200, 'image/png')
  await api('drafts/' + second.id + '/images/' + name, undefined, 400)
  assert.deepEqual(await api(upload + '/' + name), tinyPNG)
  const text = original + '\n![新图](draft-image/' + name + ')\n'
  const draft = await api('drafts', { ...first, fields: { ...fields, text } })
  await api('drafts', { ...first, fields }, 409)
  origin = await start()
  api = client(origin)
  assert.equal((await api('drafts/' + draft.id)).fields.text, text)
  assert.deepEqual(await api(upload + '/' + name), tinyPNG)
  assert.deepEqual(snapshot(path), before)
  assert.equal((await api('library')).notes.length, 1)
  console.log(
    'TC-14/15 two drafts, 4 MiB PNG accepted, +1 byte rejected, type mismatch, corruption and cross-draft reads rejected. Restart preserved text and preview.',
  )
  const payload = { path, content: text, revision, draft }
  const names = () => fs.readdirSync(file('assets')).sort()
  async function blockWrite(folder) {
    const dir = file(folder)
    const mode = fs.statSync(dir).mode & 0o777
    fs.chmodSync(dir, 0o500)
    try {
      const result = await fetch(origin + '/api/save', {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await result.json()
      assert(result.status >= 400 && data.error, 'write was not blocked. Use a non-root user')
      console.log('TC-16 blocked', folder, result.status, data.error)
    } finally {
      fs.chmodSync(dir, mode)
    }
    assert.deepEqual(snapshot(path), before)
    assert.deepEqual(snapshot('assets/已有附件.png'), other)
    assert.equal((await api('drafts/' + draft.id)).fields.text, text)
  }
  await blockWrite('assets')
  assert.deepEqual(names(), ['已有附件.png'])
  put('assets/' + name, 'another file occupies the name')
  const occupied = snapshot('assets/' + name)
  await api('save', payload, 409)
  assert.deepEqual(snapshot('assets/' + name), occupied)
  assert.deepEqual(snapshot(path), before)
  fs.unlinkSync(file('assets/' + name))
  await blockWrite('sop/软件研发')
  assert.deepEqual(names(), ['已有附件.png', name].sort())
  const afterImage = snapshot('assets/' + name)
  await api('save', payload)
  assert.deepEqual(snapshot('assets/' + name), afterImage)
  assert.deepEqual(snapshot('assets/已有附件.png'), other)
  assert.equal(read(file(path)), text.replace('draft-image/', '../../assets/'))
  assert.deepEqual(names(), ['已有附件.png', name].sort())
  assert.deepEqual(await api('image?path=assets/' + name), tinyPNG)
  assert.deepEqual(
    (await api('drafts')).map((x) => x.id),
    [second.id],
  )
  await api('drafts', { ...draft, fields }, 409)
  await api('drafts/' + second.id + '/discard', second)
  await api('drafts', { ...second, fields }, 409)
  assert.deepEqual(await api('drafts'), [])
  console.log(
    'TC-16 retry reused attachment. Exactly one new image, old image and occupied path unchanged. Stale saves cannot revive either draft.',
  )
})
