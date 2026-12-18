import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { reuse } from '../server/reuse.mjs'
import { relative, relocateLinks } from '../shared/markdown.mjs'

test('模板 SOP 仅提取步骤表格，跳过验收条件', () => {
  const text = readFileSync(new URL('../../templates/sop.md', import.meta.url), 'utf8')
  const { steps, key } = reuse('sop', text)
  assert.equal(steps.length, 3)
  assert.match(steps[0], /^准备 · /)
  assert.match(steps[2], /可交付的结果/)
  assert.equal(reuse('sop', text + '\n\n补充说明').key, key)
  assert.notEqual(reuse('sop', text.replace('准备输入', '调整输入')).key, key)
})
test('清单、顺序、GFM 转义和独立变量段落，忽略代码和示例', () => {
  const text = [
    '---',
    'name: ignored',
    '---',
    '# 任务',
    '```md',
    '## 操作步骤',
    '- [ ] 忽略',
    '```',
    '## 操作步骤',
    '- [x] 核对 **目标**',
    '- [ ] 阅读[正文](../a.md)',
    '',
    '| 步骤 | 做法 |',
    '|---|---|',
    '|A |a\\|b|',
    '',
    '## 复用文本',
    '```text',
    '评估{{材料}}',
    '```',
    '## 完成标准',
    '- [ ] 不算步骤',
  ].join('\r\n')
  const { steps, snippet } = reuse('sop', text)
  assert.deepEqual(steps, ['核对 目标', '阅读正文', 'A · a|b'])
  assert.equal(snippet, '评估{{材料}}')
  assert.deepEqual(reuse('sop', '1. 第一步\n2. 第二步').steps, ['第一步', '第二步'])
  assert.deepEqual(reuse('sop', '- [ ] 提交前\n- [x] 已复核').steps, ['提交前', '已复核'])
  assert.equal(reuse('sop', '备忘\n\n- 仅是参考'), undefined)
  for (const k of ['inbox', 'skills', 'prompts']) assert.equal(reuse(k, text), undefined)
})
test('整理引用时只重定位真实链接，保留图片说明、同页锚点、代码与外部链接', () => {
  const source = 'inbox/原始记录.md',
    target = 'tools/Codex/带图.md'
  const paragraph =
    '![图片](../assets/test.png "截图")\n\n[查看原文](#例子)\n\n[例子][a]\n\n[a]: ../prompts/doc.md?ref=a#例子'
  const rest =
    '\n\n外链 [链接](https://example.org/)\n\n`![图片](../assets/test.png)`\n\n```md\n[链接](../cases/file.md)\n```\n'
  const fixed = relocateLinks(paragraph + rest, source, target)
  assert.equal(
    fixed,
    '![图片](../../assets/test.png "截图")\n\n[查看原文](' +
      relative(target, source) +
      '#例子)\n\n[例子][a]\n\n[a]: ../../prompts/doc.md?ref=a#例子' +
      rest,
  )
  assert.equal(
    relocateLinks('![图片](draft-image/test.png)', source, target),
    '![图片](draft-image/test.png)',
  )
})

import { materialSection, groupOf } from '../shared/materials.mjs'
import { inspect, setState, linkedPaths } from '../shared/markdown.mjs'
test('只截取规则和上下文的独立复用区，嵌套示例、示例注释、缩进和末尾换行不丢失', () => {
  for (const area of ['rules', 'contexts']) {
    for (const nl of ['\n', '\r', '\r\n']) {
      const original = [
        '',
        '---',
        'name: example',
        '---',
        '## 复用文本',
        '````md',
        '  {{示例}}',
        '````',
        '[收件箱原文](../inbox/1.md)',
        '<!-- playbook-status: 已验证 -->',
        '<!-- playbook:v1 {"tags":["内部"]} -->',
        '\t保留缩进 ',
        '',
      ].join(nl)
      const path = area + '/sample.md'
      const content = '# 测试\n\n```js\n忽略\n```\n\n' + materialSection(original)
      assert.equal(reuse(area, content).snippet, original)
      assert.equal(reuse(area, setState(content, '需复查')).snippet, original)
      assert.equal(reuse(area, content + '\n\n## 例外\n\n备注').snippet, original)
      assert.deepEqual([...linkedPaths(path, content)], [])
      const info = inspect(path, content)
      assert.deepEqual(info.tags, [])
      assert.equal(info.state, '待验证')
      assert.deepEqual(info.sources, [])
    }
    assert.equal(
      reuse(area, '## 复用文本\r\n\r\n~~~\r\n  行一\r\n\r\n行二\r\n~~~').snippet,
      '  行一\r\n\r\n行二',
    )
  }
})
test('拒绝不完整、空白和有歧义的复用区，不择取任意代码块', () => {
  const section = materialSection('正文')
  for (const text of [
    '```md\n文字\n```',
    section + '\n\n' + section,
    section + '\n\n```\n额外\n```',
    section + '\n解释',
    materialSection(' \n '),
    section.slice(0, -2),
    '## 复用文本\n\n```\n只有开头',
    '## 复用文本\n\n普通说明',
    '### 复用文本\n\n```text\nx\n```',
  ]) {
    for (const area of ['rules', 'contexts']) assert.equal(reuse(area, text), undefined, text)
  }
})
test('规则与上下文参与收件箱整理时重定位链接，按第一级路径分类', () => {
  assert.equal(groupOf('rules/test.md'), '未分类')
  assert.equal(groupOf('contexts/自定/组/test.md'), '自定')
  assert.equal(
    relocateLinks(
      '[规则](../rules/a.md) [背景](../contexts/b.md)',
      'inbox/sample.md',
      'rules/项目/c.md',
    ),
    '[规则](../../rules/a.md) [背景](../../contexts/b.md)',
  )
})
