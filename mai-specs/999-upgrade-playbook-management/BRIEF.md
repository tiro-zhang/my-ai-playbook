# 999: 个人 AI 实践经验库管理体验升级

| 项 | 值 |
|---|---|
| Phase | done |
| Profile | standard |
| 优先级 | P1 |
| 负责人 | ricky.zhang |
| 目标日期 | 待填 |
| 涉及子系统 | web,templates,README |

## 一句话描述

以本地 Markdown 共享 Web 与 Codex 的分类、检索、阅读、草稿和整理流程

## 背景

按已指定的 OpenSpec 变更 upgrade-playbook-management 实施 V1.1，保留旧资料和原文

## 关键决策

复用 OpenSpec 方案 C。全流程采用 standard。实施期由 [PRD](spec/PRD.md) 登记有效 AC，原规格保留。无 Git HEAD，按 [文件基线](context/baseline.sha256) 审查。

## 上下文索引

- [素材索引](context/_INDEX.md)
- [技术方案](design/TECH_DESIGN.md) · [方案评审](review/design_review.md)
- [图解版](design/TECH_DESIGN.html) · 宽窄屏图示已核对。
- [测试计划](test/TEST_PLAN.md) · [代码评审](review/code_review.md) · [独立 Codex 会话](test/CODEX_TRIAL.md)

## 交付结果

2026-12-17 完成个人 AI 实践库 V1.1。按标准流程复用已有提案和规格，依次完成需求登记、设计与复评、图解、独立测试计划、实现、代码复评和集成验收。覆盖分类检索、连续阅读与复制、草稿和图片、版本冲突保护、Web 与 Codex 双向整理。

- [OpenSpec 实施清单](../../openspec/changes/upgrade-playbook-management/tasks.md) 34/34，严格校验通过。构建、15 项自动化测试和 Chrome 主流程通过。20 组独立测试加 2 组真实会话覆盖 48 项验收条件，回退读回通过。
- [操作说明](../../README.md)包含本机启动、明文草稿、图片限制和冲突处理。正式资料未改，未提交或推送。手机宽度用 Chrome 模拟，未做真机验证。
