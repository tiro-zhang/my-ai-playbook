import { join } from 'node:path'
import { write, header } from '../transfer-fixture.mjs'
const skill = 'skills/shot-plan/SKILL.md',
  rule = 'rules/项目/分镜规则.md'
const guide = 'references/guide.md',
  template = 'assets/plan.md'
const pad = Array.from(
  { length: 24 },
  (_, i) => '第 ' + (i + 1) + ' 段，核对分镜构图与人物位置。',
).join('\n\n')
const planText =
  '# 分镜模板\n\n' +
  pad +
  '\n\n## 检查\n\n镜头语言\n\n|分镜|画面|\n|---|---|\n|1|' +
  '横'.repeat(132) +
  '|\n\n~~~\n' +
  'x'.repeat(275) +
  '\n~~~\n\n' +
  pad
const guideText =
  '# 阅读指南\n\n![不加载](https://example.invalid/pixel)\n\n<script>window.executed=true</script>\n\n' +
  pad +
  '\n\n[打开分镜模板](../assets/plan.md#检查)\n\n[无效标题](../assets/plan.md#没有)\n\n' +
  pad
const entryBody =
  '# 分镜助手\n\n[查看规则](../../rules/项目/分镜规则.md)\n\n' +
  pad +
  '\n\n[阅读完整指南](references/guide.md)\n\n[无效文件](references/not-here.md)\n\n' +
  pad
function seed(f) {
  const dir = f.pack('library', 'shot-plan', entryBody)
  write(join(dir, guide), guideText)
  write(join(dir, template), planText)
  write(join(dir, 'scripts/local.sh'), '#!/bin/sh\ntouch ' + join(f.base, 'executed') + '\n', 0o755)
  write(join(dir, 'assets/示例.bin'), Buffer.of(0, 1, 2, 3))
  write(join(dir, 'nested/SKILL.md'), header('nested'))
  write(join(f.root, rule), '# 分镜规则\n\n先确认人物方向。')
  return dir
}

export { skill, rule, guide, template, planText, seed }
