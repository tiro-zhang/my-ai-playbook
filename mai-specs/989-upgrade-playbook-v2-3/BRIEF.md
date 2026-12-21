# 989: AI Playbook V2.3 资产关联与场景化组合

| 项 | 值 |
|---|---|
| Phase | done |
| Profile | standard |
| 优先级 | P1 |
| 负责人 | ricky.zhang |
| 目标日期 | 未指定 |
| 涉及子系统 | web/server,web/shared,web/src,web/tests |

## 一句话描述

双向关联个人资产，按场景保存任务清单，查看配套能力并核对复制材料

## 背景

自动推荐无法保留手动搭配，临时组合在下次任务需要重新选材和排序。

## 关键决策

按 standard 走完整流程。关联与场景组合分开维护，配套成员只供查阅。使用时核对原件，避免复制错误版本。

## 上下文索引

- [素材索引](context/_INDEX.md)
- [产品规格与有效 AC](spec/PRD.md) · 沿用 R1–R4、T1–T8。
- [技术方案](design/TECH_DESIGN.md) · [HTML 审阅版](design/TECH_DESIGN.html) · [设计评审](review/design_review.md)已复核复制与并发边界。
- [实施清单](../../openspec/changes/upgrade-playbook-v2-3/tasks.md)
- [业务验收记录](test/TEST_PLAN.md) · 19 组用例覆盖 29 个场景，附独立构建及异常复验结果。
- [代码评审与复验](review/code_review.md) · 记录本期增量、发现和验证边界。
- [使用说明](../../README.md#记住常用搭配) · 建立双向关联，在具名场景保存和复用清单。

## 交付结果

2026-12-20 完成实现、设计与代码复评、独立验收和全仓回归。132 项自动化测试、11 个浏览器脚本和独立验收 19 组均通过。验证基线包含工作区已有的 V2.2。375 像素触屏与剪贴板采用模拟环境。

关联与组合分别写入本机资料库的 `.playbook/relationships.json` 和 `.playbook/scene-combinations.json`。备份时需另存这两份记录。
