# Proposal

**在个人 AI 资产库中管理规则与上下文** · 第一期

## Why

开始一项新任务时，用户常要从项目的 `AGENTS.md` 里找出协作要求，再从几份文档里挑选背景资料，最后拼上提示词。工作台已经可以管理提示词和 Skill，还缺少单独维护规则、复用背景知识以及核对本次交给 AI 的全部文字的入口。

## What Changes

- 资产库从六类扩展到八类。**Agent 规则（Rules）**记录 AI 应遵守的约束，按全局、项目、专项整理。**上下文（Context）**记录 AI 需要了解的事实，按个人、项目、业务、技术整理。两类都有专属模板，支持新建、编辑、草稿、收件箱整理、搜索、分类、收藏、单独复制、删除与恢复。
- 用户可主动选择本地 Markdown，预览、脱敏并另存成其中一类。规则另提供「扫描本机规则」，按来源查看 `AGENTS.md` 和 `CLAUDE.md`，勾选需要的文件，逐份核对后入库。保留来源原件，库中副本使用独立名称。编辑、恢复或删除副本均不改变原规则。
- 在资产库中选择规则、上下文和提示词，调整顺序、移除条目，逐段核对后一次复制。只使用选中内容，保持每篇资产独立。复制前提示核对个人信息和内部材料，工作台不自动发送或执行。
- 按八类更新模板中心、全库搜索、统计、Codex 整理目标及本机回收站。已有六类资产、收件箱和完整 Skill 同步继续按原路径使用，打开工作台无需迁移历史文件。

**验收主线（虚构示例）**　用户从当前项目的规则文件中选取协作要求，导入一份脱敏的项目架构说明，再选择已有的技术评审提示词。用户把规则放在最前，移除不相关的背景，核对并复制给 AI。之后删除库内规则并恢复，项目原规则及另外两篇资产始终未改动。

**本期边界**　仅管理库内 Markdown 副本和本次组合。暂不写回项目或用户配置，不遍历整机、不自动同步、不自动加载规则、不持久化组合、不接入模型。已确认的交付为 OpenSpec 规划材料，产品行为待后续实施。

## Capabilities

### New Capabilities

- `rules-and-context-assets` — 两类正式资产的分类、存放、专属模板、查找、单独复用及生命周期。
- `local-markdown-import` — 本地 Markdown 选择与规则发现、来源区分、只读核对、脱敏及安全另存。
- `task-composition` — 跨类型选取、排序、内容预览、敏感信息提醒与复制。

### Modified Capabilities

无。当前 `openspec/specs/` 没有已发布能力。沿用[资产分类](../upgrade-playbook-management/specs/practice-metadata/spec.md)、[阅读复用](../upgrade-playbook-management/specs/asset-reading/spec.md)、[编辑保护](../upgrade-playbook-management/specs/markdown-authoring/spec.md)及[回收站](../add-selective-skill-sync/specs/asset-deletion/spec.md)的既有行为，本变更明确其中六类清单扩展到八类的范围。

## Impact

| 影响面 | 后续实施范围 |
| --- | --- |
| [Web 工作台](../../../web/src/) | 类型、模板、编辑、检索、阅读、统计、导入与组合面板，桌面及窄屏操作 |
| [本机服务](../../../web/server/) 与 [Markdown 处理](../../../web/shared/) | 扩展资料路径与草稿类型，限定只读扫描来源，复用同源检查、版本保护和回收站，统一复制内容 |
| [使用说明](../../../README.md) 与 [模板](../../../templates/) | 约定 `rules/`、`contexts/` 两个目录，说明原件、副本和组合的区别及隐私边界 |
| [隔离验收](../../../web/tests/) | 临时项目与虚构用户目录，验证原件不变、选择准确、冲突保护及旧功能兼容 |

[设计与交互](design.md) · [资产管理](specs/rules-and-context-assets/spec.md) · [本地导入](specs/local-markdown-import/spec.md) · [组合复用](specs/task-composition/spec.md) · [任务清单](tasks.md)
