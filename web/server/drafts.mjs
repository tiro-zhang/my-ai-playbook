import fs from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { atomic, resolve, check, stat, hash } from './files.mjs'
import { areas } from '../shared/materials.mjs'

const base = ['.playbook', 'drafts']
const validId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
const imageName = /^([a-f0-9-]{36})\.(png|jpeg|webp)$/
function validate(id) {
  check(typeof id === 'string' && validId.test(id), '无效的草稿标识')
}
function location(id, name = 'entry.json') {
  validate(id)
  if (name !== 'entry.json') validate(imageName.exec(name)?.[1])
  return [...base, id, name]
}

export function draftStore(root) {
  function read(id) {
    const parts = location(id)
    for (let i = 1; i < parts.length; i++) {
      const dir = stat(join(root, ...parts.slice(0, i)))
      check(dir, '草稿已失效，请保留输入并重新打开', 409)
      check(dir.isDirectory(), '目标目录不可用')
    }
    const file = resolve(root, parts)
    check(stat(file), '草稿已失效，请保留输入并重新打开', 409)
    const text = fs.readFileSync(file, 'utf8')
    return { ...JSON.parse(text), id, revision: hash(text) }
  }
  function list() {
    const dir = join(root, ...base)
    if (!stat(join(root, base[0]))?.isDirectory() || !stat(dir)?.isDirectory()) return []
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .flatMap((item) => {
        if (!item.isDirectory() || !validId.test(item.name)) return []
        try {
          const { id, revision, fields, updated } = read(item.name)
          return [
            { id, revision, title: fields.name || '未命名', updated, category: fields.category },
          ]
        } catch {
          return []
        }
      })
      .sort((a, b) => b.updated - a.updated)
  }
  function requireVersion({ id, revision }) {
    const current = read(id)
    check(current.revision === revision, '草稿已在其他窗口改变，请复制输入后重新打开', 409)
    return current
  }
  function save({ id, revision, fields }) {
    check(
      fields &&
        typeof fields.name === 'string' &&
        typeof fields.text === 'string' &&
        areas.includes(fields.category),
      '草稿字段不完整',
    )
    if (id !== undefined) requireVersion({ id, revision })
    else {
      check(!revision, '新草稿不能指定版本')
      id = randomUUID()
    }
    const value = JSON.stringify({ updated: Date.now(), fields })
    atomic(resolve(root, location(id), !revision), value, revision)
    return { id, revision: hash(value) }
  }
  function discard(ref) {
    requireVersion(ref)
    const file = resolve(root, location(ref.id))
    const dir = join(root, ...base, ref.id)
    const attachments = fs
      .readdirSync(dir)
      .filter((name) => name !== 'entry.json')
      .map((name) => {
        check(imageName.test(name), '草稿目录含未知文件，请先人工检查')
        return resolve(root, location(ref.id, name))
      })
    for (const image of attachments) fs.unlinkSync(image)
    fs.unlinkSync(file)
    fs.rmdirSync(dir)
    return { removed: true }
  }
  async function upload(id, bin, mime) {
    read(id)
    const format = mime.split('/')[1]
    check(
      ['jpeg', 'webp', 'png'].includes(format) && bin.length > 0,
      '仅可粘贴 PNG、JPEG、WebP 静态图片',
    )
    check(bin.length <= 4194304, '每张图片最多 4 MiB', 413)
    try {
      const image = sharp(bin, { limitInputPixels: 24_000_000, failOn: 'warning' })
      const meta = await image.metadata()
      if (
        meta.format !== format ||
        (meta.pages || 1) > 1 ||
        (format === 'png' && bin.includes(Buffer.from('acTL')))
      )
        throw Error()
      await image.raw().toBuffer()
    } catch {
      check(false, '图片格式不符、损坏、为动图或超过 2400 万像素')
    }
    read(id)
    const name = randomUUID() + '.' + format
    atomic(resolve(root, location(id, name)), bin)
    return { name }
  }
  function image(id, name) {
    check(typeof name === 'string' && imageName.test(name), '无效的暂存图引用')
    read(id)
    const file = resolve(root, location(id, name))
    check(stat(file), '暂存图不存在或不属于该草稿')
    return fs.readFileSync(file)
  }
  function publish(id, name) {
    const bin = image(id, name)
    const file = resolve(root, ['assets', name], true)
    if (stat(file))
      check(hash(fs.readFileSync(file)) === hash(bin), '附件同名，未覆盖，请重新粘贴图片', 409)
    else atomic(file, bin)
    return 'assets/' + name
  }
  return { list, read, requireVersion, save, discard, upload, image, publish }
}
