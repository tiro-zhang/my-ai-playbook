import fs from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { atomic, check, fileIdentity, hash, resolve, stat } from './files.mjs'
import { conflict, exact, locked } from './operations.mjs'
import { notePath } from './library.mjs'
import { isComposable } from '../shared/materials.mjs'
import { sceneKey } from '../shared/scenes.mjs'

const digest = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
const label = (s) =>
  typeof s === 'string' && s.trim() && s.isWellFormed() && !/[\x00-\x1f\x7f]/.test(s)
const key = (ref) => ref.plugin ?? ref.path
const same = (left, right) =>
  key(left) === key(right) &&
  left.version === right.version &&
  left.generation === right.generation &&
  left.name === right.name
const pairKey = (pair) => JSON.stringify(pair.map(key))
const members = (item) => [...item.materials, ...item.companions]

function personal(ref) {
  exact(ref, ['path', 'generation', 'version'])
  const [area] = notePath(ref.path)
  check(
    area !== 'inbox' &&
      digest(ref.version) &&
      Number.isSafeInteger(ref.generation) &&
      ref.generation >= 0,
    '请选择当前库内的正式资产',
  )
  return area
}

function pairOf(value) {
  check(Array.isArray(value) && value.length === 2, '请选择两份资产')
  const [a, b] = value
  personal(a)
  personal(b)
  check(a.path !== b.path, '不能关联资产自身')
  return a.path < b.path ? [a, b] : [b, a]
}

function unique(values, reason) {
  check(new Set(values).size === values.length, reason)
}

function checkPairs(items) {
  const keys = items.map((pair) => {
    const sorted = pairOf(pair)
    check(pair[0] === sorted[0], '关联记录顺序异常')
    return pairKey(pair)
  })
  unique(keys, '已有相同关联')
}

function checkCombination(item) {
  exact(item, ['id', 'scene', 'name', 'materials', 'companions'])
  check(
    typeof item.id === 'string' &&
      /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(item.id),
    '组合标识无效',
  )
  check(label(item.scene) && item.scene === item.scene.trim(), '请选择具名场景')
  check(label(item.name) && item.name === item.name.trim(), '请填写组合名称')
  check(Array.isArray(item.materials) && Array.isArray(item.companions), '请核对组合成员')
  const all = members(item)
  check(all.length, '请至少添加一项材料或参考')
  for (const ref of item.materials)
    check(isComposable(personal(ref)), '仅规则、上下文和提示词可以组合复制')
  for (const ref of item.companions) {
    if (ref?.plugin !== undefined) {
      exact(ref, ['plugin', 'name', 'version'])
      check(
        digest(ref.plugin) && label(ref.name) && typeof ref.version === 'string',
        '插件引用无效',
      )
    } else check(!isComposable(personal(ref)), '请将文字放入可复制的内容')
  }
  unique(all.map(key), '同一成员只能添加一次')
}

function checkCombinations(items) {
  items.forEach(checkCombination)
  unique(
    items.map((item) => item.id),
    '组合标识重复',
  )
  unique(
    items.map((item) => JSON.stringify([sceneKey(item.scene), sceneKey(item.name)])),
    '该场景已有同名组合，请更换名称',
  )
}

// Each record set has its own revision and failure boundary. Only the initial absence is empty.
function store(root, name, validate) {
  const parts = ['.playbook', name]
  function read() {
    try {
      const file = resolve(root, parts)
      const before = stat(file)
      if (!before) return { revision: null, items: [] }
      const identity = fileIdentity(before)
      const raw = fs.readFileSync(file, { flag: fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW })
      conflict(identity === fileIdentity(stat(file)))
      const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw))
      exact(value, ['format', 'items'])
      check(value.format === 1 && Array.isArray(value.items), '记录格式不兼容')
      validate(value.items)
      const checksum = hash(raw)
      return { revision: hash(checksum + ':' + identity), items: value.items, checksum, identity }
    } catch {
      check(false, '无法读取 ' + name + '，请检查本机记录后重试。', 409)
    }
  }
  function list() {
    if (!stat(join(root, '.playbook'))) return { revision: null, items: [] }
    const { revision, items } = read()
    return { revision, items }
  }
  function write(revision, change) {
    return locked(root, () => {
      const previous = stat(join(root, '.playbook')) ? read() : { revision: null, items: [] }
      conflict(revision === previous.revision, '其他窗口已更新记录，请重新读取后再操作。')
      const items = change(previous.items)
      if (items !== previous.items) {
        validate(items)
        const file = resolve(root, parts, true)
        atomic(file, JSON.stringify({ format: 1, items }), previous.checksum, previous.identity)
      }
      return list()
    })
  }
  return { list, write }
}

export function taskLibrary(root, data, plugins) {
  const libraryId = hash(root)
  const pairs = store(root, 'relationships.json', checkPairs)
  const combos = store(root, 'scene-combinations.json', checkCombinations)
  function action(fields, run) {
    return (input) => {
      exact(input, ['libraryId', ...fields])
      conflict(input.libraryId === libraryId, '资料库已切换，请重新打开。')
      return run(input)
    }
  }
  function snapshot(id) {
    try {
      const { name, version, source, path } = plugins.load(id).row
      return { id, name, version, source, path }
    } catch {
      return { id, error: '插件快照缺失或校验失败，请重新选择。' }
    }
  }
  function verify(refs) {
    if (!refs.length) return
    const notes = new Map(data.list().notes.map((n) => [n.path, n]))
    for (const ref of refs) {
      if (ref.plugin) {
        const row = snapshot(ref.plugin)
        conflict(!row.error, row.error)
        conflict(
          row.name === ref.name && row.version === ref.version,
          '插件版本已变化，请重新选择。',
        )
      } else {
        const note = notes.get(ref.path)
        conflict(
          note && note.copyRevision === ref.version && note.generation === ref.generation,
          ref.path + ' 已变化或移走，请重新核对。',
        )
      }
    }
  }
  function link(add) {
    return action(['revision', 'pair'], ({ revision, pair }) =>
      pairs.write(revision, (items) => {
        const sorted = pairOf(pair)
        const id = pairKey(sorted)
        const index = items.findIndex((row) => pairKey(row) === id)
        if (!add) {
          conflict(index >= 0, '关联已不存在，请重新读取。')
          return items.filter((_, i) => i !== index)
        }
        verify(sorted)
        if (index < 0) return [...items, sorted]
        conflict(
          items[index].every((ref, i) => same(ref, sorted[i])),
          '原关联已变化，请先解除后再添加。',
        )
        return items
      }),
    )
  }
  return {
    'relationships/list': action([], pairs.list),
    'relationships/add': link(true),
    'relationships/remove': link(false),
    'combinations/list': action([], combos.list),
    'combinations/save': action(['revision', 'item'], ({ revision, item }) =>
      combos.write(revision, (items) => {
        const fresh = item?.id === undefined
        const next = fresh ? { ...item, id: randomUUID() } : item
        checkCombination(next)
        const previous = items.find((row) => row.id === next.id)
        conflict(fresh ? !previous : previous, '组合已不存在，请重新读取。')
        // An unchanged missing entry may survive an edit. It cannot be moved to another
        // group (checked above), substituted, or imported from a different definition.
        const old = new Map(previous ? members(previous).map((ref) => [key(ref), ref]) : [])
        verify(members(next).filter((ref) => !old.has(key(ref)) || !same(old.get(key(ref)), ref)))
        return fresh ? [...items, next] : items.map((row) => (row === previous ? next : row))
      }),
    ),
    'combinations/remove': action(['revision', 'id'], ({ revision, id }) =>
      combos.write(revision, (items) => {
        const next = items.filter((row) => row.id !== id)
        conflict(next.length < items.length, '组合已不存在，请重新读取。')
        return next
      }),
    ),
    'combinations/resolve': action(['ids'], ({ ids }) => {
      check(Array.isArray(ids) && ids.every(digest), '插件标识无效')
      return [...new Set(ids)].map(snapshot)
    }),
  }
}
