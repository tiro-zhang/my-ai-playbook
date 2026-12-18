# 996: 跨工具 Skill 管理

| 项 | 值 |
|---|---|
| Phase | dev |
| Profile | standard |
| 优先级 | P1 |
| 负责人 | 本机 Git 用户 |
| 目标日期 | 待填 |
| 涉及子系统 | web/server,web/src,web/tests |

## 一句话描述

统一扫描、按来源收录和多目标分发，支持自定义工具

## 背景

不同工具可能共享一个目录，也可能保留独立版本，逐个同步容易误覆盖

## 关键决策

采用统一管理和自定义扩展。标准流程含设计与代码复评、隔离业务验收。唯一有效需求与 AC 见 [PRD](spec/PRD.md)。

## 上下文索引

- [素材索引](context/_INDEX.md)
- [技术方案](design/TECH_DESIGN.md) · [审阅版](design/TECH_DESIGN.html) · [设计评审](review/design_review.md)
