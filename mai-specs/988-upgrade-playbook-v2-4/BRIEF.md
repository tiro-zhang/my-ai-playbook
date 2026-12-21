# 988: AI Playbook V2.4 版本管理、同步状态与健康检查

| 项 | 值 |
|---|---|
| Phase | done |
| Profile | standard |
| 优先级 | P1 |
| 负责人 | ricky.zhang |
| 目标日期 | 未指定 |
| 涉及子系统 | web/server,web/shared,web/src,web/tests |

## 一句话描述

回看和恢复八类资产，核对各工具 Skill 副本，定位问题并复检

## 背景

个人资产被编辑、组合和分发后，需要保留可找回的版本，判明副本差异和使用影响。

## 关键决策

按 standard 完成规格、技术方案、设计与代码评审、独立业务验收。八类个人资产本机留版，整包比较按工具分开核对。健康检查只读，写入沿用原流程。

## 上下文索引

- [素材索引](context/_INDEX.md)
- [产品规格与有效 AC](spec/PRD.md) · 沿用 V1–V6、S1–S5、H1–H6 共 40 个场景。
- [技术方案](design/TECH_DESIGN.md) · [HTML 审阅版](design/TECH_DESIGN.html) · [设计复评](review/design_review.md)
- [业务验收](test/TEST_PLAN.md) · 17 项 AC、40 个场景、两条连续路径独立验收通过。
- [代码评审与复验](review/code_review.md) · 四项阻塞均已修复并复验通过。
- [实施清单](../../openspec/changes/upgrade-playbook-v2-4/tasks.md) · 32 项全部完成。
- [使用说明](../../README.md#保存比较和恢复版本) · 工作台正式改动自动留版，外部编辑前先手动保存。本机历史为明文。

## 交付结果

2026-12-20 完成。因涉及原件恢复、多工具授权和验证依据，按 standard 完成全部阶段。160 项自动化测试、全量浏览器回归、旧版往返、OpenSpec 严格校验和 Git 差异检查通过。核对使用隔离库、临时工具目录和 375 像素模拟触屏，未验证第三方工具实际加载或手机真机。以工作区已有 V2.2、V2.3 为基础，未提交或推送。
