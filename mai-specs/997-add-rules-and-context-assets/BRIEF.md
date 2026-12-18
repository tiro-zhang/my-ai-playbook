# 997: Agent 规则与上下文资产

| 项 | 值 |
|---|---|
| Phase | done |
| Profile | standard |
| 优先级 | P1 |
| 负责人 | ricky.zhang |
| 目标日期 | 待填 |
| 涉及子系统 | web,templates,README |

## 一句话描述

管理规则与背景资料，选择导入 Markdown，组合规则、上下文和提示词后复制

## 背景

沿用已确认的 add-rules-and-context-assets，保留生效配置，脱敏后收录独立副本

## 关键决策

采用 standard 完整流程。以 [PRD 第 9 节](spec/PRD.md)为唯一有效 AC 索引，复用[已确认的实施清单](../../openspec/changes/add-rules-and-context-assets/tasks.md)。实际读写测试使用临时项目与虚构用户目录。

## 上下文索引

- [素材索引](context/_INDEX.md)
- [需求和验收条件](spec/PRD.md)
- [技术方案](design/TECH_DESIGN.md) · [图解](design/TECH_DESIGN.html) · [方案评审](review/design_review.md)
- [独立验收计划](test/TEST_PLAN.md)
- [代码复评与截图](review/code_review.md)

## 交付结果

2026-12-17 已完成 27 项任务。经完整方案、实现、修复复评与独立验收，八类管理、选择导入和临时组合可用。58 项开发测试、四组浏览器回归和 33 项独立验收全部通过，覆盖 15 条 AC、41 个场景和旧版只读回退。已核对本地正式入口，未改动个人资料或生效配置。
