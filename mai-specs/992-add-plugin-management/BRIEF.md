# 992: 插件扫描、收录与安装

| 项 | 值 |
|---|---|
| Phase | done |
| Profile | standard |
| 优先级 | P1 |
| 负责人 | 本机 Git 用户 |
| 目标日期 | 待填 |
| 涉及子系统 | web/src,web/server,web/tests |

## 一句话描述

从多工具、GitHub 和自定义目录收录插件，提取 Skill 并同步到兼容工具

## 背景

现有 Skill 流程排除了插件缓存，无法保留插件版本、组成和安装来源。

## 关键决策

插件整包独立收录，按需提取 Skill。五种来源可组合扫描，按目标安装。安装涉及工具配置，须做设计及代码复评、隔离实装验收。

## 上下文索引

- [素材索引](context/_INDEX.md)
- [有效需求及 AC](spec/PRD.md)
- [技术设计](design/TECH_DESIGN.md)
- [设计复评](review/design_review.md)
- [实施任务](../../openspec/changes/add-plugin-management/tasks.md)
- [业务验收](test/TEST_PLAN.md)
- [代码复评](review/code_review.md)

## 交付结果

已完成需求、设计及复评、开发与业务验收。含 V2 和 V2.1 的工作区通过 117 项服务测试、桌面和模拟触屏回归、隔离双端实装及规格校验。单独检出插件管理改动后，构建、92 项服务测试、插件桌面和模拟触屏测试及双端隔离安装均通过。Cursor 提供手动指引，未验证客户端实装。快照只保存在本机。
