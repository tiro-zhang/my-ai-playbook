# 994: AI Playbook V2.0 资产查找与 Skill 复用

| 项 | 值 |
|---|---|
| Phase | done |
| Profile | standard |
| 优先级 | P0 |
| 负责人 | ricky.zhang |
| 目标日期 | 未指定 |
| 涉及子系统 | 资产库、个人 Skill、场景与分类、工具同步 |

## 一句话描述

按场景找资产，阅读包内文件并直接同步当前 Skill，支持批量分类

## 背景

场景入口与个人内容脱节，查找时被管理操作打断，读模板和同步要离开当前 Skill。

## 关键决策

按 standard 完整流程交付。原 OpenSpec 为输入快照，需求与 33 个验收场景统一在 [PRD](spec/PRD.md) 维护，实施进度复用 [原任务清单](../../openspec/changes/upgrade-playbook-v2/tasks.md)。

## 交付结果

2026-12-19 完成 32 项任务。资产库先显示分类和结果，选中后阅读。个人 Skill 支持沿链接查看包内文件、主动核对工具副本和预览整包同步。列表与收录结果均可单独预览、确认分类。见[操作说明](../../README.md#按场景找回与整理资产)。

需求、设计、两轮评审及修正、实施与独立验收已完成。构建、100 项自动化测试、7 组浏览器回归、16 个业务用例均通过。新旧版本互读无需迁移。触控与 GitHub 来源使用模拟环境，未验证手机实机或外部工具加载。

## 上下文索引

- [素材索引](context/_INDEX.md)
- [技术设计](design/TECH_DESIGN.md) · [方案评审与复评](review/design_review.md)
- [设计图解](design/TECH_DESIGN.html)
- [业务验收计划](test/TEST_PLAN.md)
- [代码评审与复评](review/code_review.md)
- [开发验证](test/DEVELOPMENT.md)
- [独立验收](test/ACCEPTANCE.md)
