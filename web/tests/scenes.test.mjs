import test from 'node:test'
import assert from 'node:assert/strict'
import { inspect, setFields } from '../shared/markdown.mjs'
import { catalog, matchesScene, sceneLabel, parseValues, facetValue } from '../shared/scenes.mjs'

function note(path, scenes) {
  const body = scenes === undefined ? '# 记录' : setFields('# 记录', { scenes })
  return { path, info: inspect(path, body) }
}
test('C1/C2 只计算正式路径，去重、场景并集、未设场景与同名文字各自独立', () => {
  const skill = note('skills/shot/SKILL.md', ['短片制作', 'Edit', 'edit'])
  const rule = note('rules/项目/规则.md', ['短片制作'])
  const inbox = note('inbox/草稿.md', ['短片制作'])
  const literal = note('tools/IDE/工具.md', ['未设场景'])
  const unset = note('contexts/项目/记录.md')
  const notes = [
    skill,
    rule,
    inbox,
    literal,
    unset,
    note('sop/写作/方法.md'),
    note('prompts/写作/起草.md', []),
  ]
  const other = [
    'templates/a.md',
    '.playbook/drafts/one.md',
    '.playbook/trash/b.md',
    'open-source-skills/one/SKILL.md',
  ].map((path) => note(path, ['短片制作']))
  const data = catalog([...notes, skill, ...other], ['软件研发'], { custom: ['空白'], order: [] })
  assert.equal(data.total, 6)
  assert.equal(data.unassigned, 2)
  assert.equal(data.scenes[0].name, '短片制作')
  assert.deepEqual(Object.fromEntries(data.scenes.map((s) => [s.name, s.count])), {
    短片制作: 2,
    Edit: 1,
    未设场景: 1,
    写作: 1,
    软件研发: 0,
    空白: 0,
  })
  const result = notes.filter((n) => matchesScene(n, ['短片制作', 'EDIT']))
  assert.deepEqual(result, [skill, rule])
  assert.deepEqual(
    result.filter((n) => n.path.startsWith('skills/')),
    [skill],
  )
  assert.deepEqual(
    notes.filter((n) => matchesScene(n, [], true)),
    [unset, notes.at(-1)],
  )
  assert.deepEqual(
    notes.filter((n) => matchesScene(n, ['未设场景'])),
    [literal],
  )
  assert.equal(sceneLabel('未设场景'), '场景 · 未设场景')
  assert.equal(sceneLabel('全部场景'), '场景 · 全部场景')
  assert.ok(matchesScene(inbox, []))
})
test('C3 用户顺序优先，剩余项稳定排序，空候选不产生关联', () => {
  const notes = [note('cases/a.md', ['编程', '办公']), note('cases/b.md', ['编程', '视频'])]
  const prefs = { custom: ['Study'], order: ['study', '视频'] }
  const a = catalog(notes, [], prefs)
  assert.deepEqual(
    a.scenes.map((row) => row.name),
    ['Study', '视频', '编程', '办公'],
  )
  assert.equal(a.scenes[0].count, 0)
  assert.deepEqual(a, catalog([...notes].reverse(), [], prefs))
  assert.equal(catalog(notes, [], { order: [], custom: [] }).scenes[0].name, '编程')
})

test('T1 只剩任务组合的场景可排序，保留原场景拼写与资产数量', () => {
  const prefs = { custom: ['Edit'], order: ['预算', 'Edit'] }
  const data = catalog([note('cases/a.md', ['拍摄'])], [], prefs, ['预算', '预算', 'edit', '拍摄'])
  assert.equal(data.total, 1)
  assert.deepEqual(data.scenes, [
    { name: '预算', count: 0, custom: false },
    { name: 'Edit', count: 0, custom: true },
    { name: '拍摄', count: 1, custom: false },
  ])
})

test('C3/C4 场景和标签候选可含分隔符和引号，普通多选保留首次拼写', () => {
  const values = ['策划，剪辑', '成本', 'A,B', '导演、"监制"', '“标题”', '赞成 "或" 反对']
  for (const separator of ['，', ', ', '、']) {
    const text = values.map(facetValue).join(separator)
    assert.deepEqual(parseValues(text), values)
    assert.deepEqual(parseValues(separator + text + separator), values)
  }
  assert.deepEqual(parseValues('，   ， , 、'), [])
  assert.deepEqual(parseValues(' , 视频  ，， Edit,edit、 视频， 笔记 '), ['视频', 'Edit', '笔记'])
  assert.deepEqual(parseValues('"未配对'), ['"未配对'])
  assert.deepEqual(parseValues('""，成本'), ['成本'])
})
