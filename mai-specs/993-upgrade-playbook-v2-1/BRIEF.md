# 993: AI Playbook V2.1 文档检索与结果分类

| 项 | 值 |
|---|---|
| Phase | done |
| Profile | standard |
| 优先级 | P0 |
| 负责人 | ricky.zhang |
| 目标日期 | 未指定 |
| 涉及子系统 | 个人 Skill 文档、搜索与阅读、场景与批量分类 |

## 一句话描述

从关键词直达个人 Skill 包内原文，保留结果筛选，批量预览并关联场景

## 背景

附件里的内容无法通过入口找回，从首页切到资产库整理还要重建筛选和选择。

## 关键决策

按 standard 依次完成需求、设计、方案评审、业务测试计划、开发、代码评审和实际验收。以 [PRD](spec/PRD.md) 为唯一有效的验收依据，保留原始 OpenSpec 作为输入，复用 [28 项任务](../../openspec/changes/upgrade-playbook-v2-1/tasks.md) 跟踪进度。

## 交付结果

2026-12-19 完成 28 项实施任务。从首页、全库搜索或当前列表查找个人 Skill 文档，点片段直达原文，返回后可沿用筛选和选择。从「整理结果」或「管理场景 → 关联资产」进入，核对路径、隐藏项和实际更新数，再确认分类。操作示例见[查找与阅读](../../README.md#查找、阅读与复用)和[场景整理](../../README.md#按场景找回与整理资产)。

构建、108 项自动化测试、8 套浏览器回归和 [26 项独立业务验收](test/ACCEPTANCE.md)通过。长页返回丢焦点、片段过期提示不在视口内、查找中提前显示零条均已复验关闭。旧 V2 可读取已保存分类及附件，无需迁移。触控使用 375 像素模拟视口，未验证手机实机或外部工具加载。

## 上下文索引

- [素材索引](context/_INDEX.md)
- [技术设计](design/TECH_DESIGN.md) · [设计图解](design/TECH_DESIGN.html) · [方案评审与复评](review/design_review.md)
- [业务测试计划](test/TEST_PLAN.md) · [开发验证](test/DEVELOPMENT.md) · [代码评审与复评](review/code_review.md) · [独立验收](test/ACCEPTANCE.md)
