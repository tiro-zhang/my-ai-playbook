# Proposal

**AI Playbook V2.3 · 资产关联与场景化组合**

## Why

标签相似能帮用户发现资料，却记不住用户亲自选过的搭配。下一次做相同任务时，用户还得重新找材料、排顺序，另行查找配套的 Skill 和插件。

## What Changes

- **在资产间手动建立关联。** 两篇个人正式资产可以直接关联，从任一端查看对方或解除关联。详情页分别展示手动关联、现有自动推荐和所属任务组合。
- **在一个场景下保存多套组合。** 从具名场景新建、编辑、删除组合，或在现有「组合使用」中选择「保存为组合」。保存成员引用和顺序，保留随用随关的临时模式。
- **以任务清单复用。** 规则、上下文、提示词可以临时勾选、排序、预览和复制。个人 Skill、SOP 等参考资料和本机已收录的插件可以直接打开。调整本次清单不改默认组合。
- **复用前核对原件。** 提示已变化或失效的成员。用户可核对最新内容、排除问题项或编辑组合。预览后若所选材料再次变化，停止复制，保留其余选择。

**示例**　在「视频创作」下保存「制作前预算」和「混合式制作」。两套组合共用一条制作规则，分别配套积分分析和混合制作 Skill。打开规则可以反查两套组合。删除「制作前预算」后，规则和积分分析 Skill 之间单独建立的关联仍保留。

## Capabilities

### New Capabilities

- `asset-relationships` — [资产手动关联](specs/asset-relationships/spec.md)，覆盖独立建联、双向查看、解除、异常识别及与推荐的分工。
- `scene-combinations` — [场景任务组合](specs/scene-combinations/spec.md)，覆盖场景入口、成员反查、保存与编辑、清单复用、配套查看和安全复制。

### Modified Capabilities

## Impact

- 当前正式规格库为空。沿用[场景管理](../upgrade-playbook-v2/specs/scene-management/spec.md)的分类和计数。扩展[临时组合](../add-rules-and-context-assets/specs/task-composition/spec.md)的显式保存入口，原有复制范围和核对规则继续生效。插件沿用[指定快照阅读](../separate-plugin-library/specs/plugin-library-navigation/spec.md)。
- [工作台](../../../web/src/)涉及场景、资产详情、组合面板和阅读返回。[本机服务](../../../web/server/)增加当前库的关联和组合元数据读写。计划复用现有本机存储与校验，无需迁移 Markdown、改动插件原件或引入外部服务。
- 实施阶段补充[使用说明](../../../README.md)和[回归测试](../../../web/tests/)。本期不含关系图谱、自动生成整段指令、任务执行、工作流编排或跨设备同步。

[技术设计](design.md) · [实施与验收任务](tasks.md)
