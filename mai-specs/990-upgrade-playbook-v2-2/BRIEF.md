# 990: AI Playbook V2.2 统一搜索与插件浏览

| 项 | 值 |
|---|---|
| Phase | done |
| Profile | standard |
| 优先级 | P1 |
| 负责人 | ricky.zhang |
| 目标日期 | 未指定 |
| 涉及子系统 | web/server,web/shared,web/src,web/tests,README.md |

## 一句话描述

按来源查找个人资料、插件和开源收藏的原文，支持按 Skill 浏览插件与选择命中版本

## 背景

只记得用法或附件中的关键词时，需要先猜来源，插件里的单个 Skill 容易被漏掉。

## 关键决策

- 首页和全库搜索默认查三个本地来源，全文按完整匹配的证据排序。插件库默认按插件，支持按 Skill 浏览。
- 采用标准流程。因涉及三类读取边界、版本选择和导航恢复，安排设计评审、独立测试计划、实现、代码评审与集成验收。

## 交付结果

- 2026-12-20 完成统一全文搜索、按插件与按 Skill 浏览、命中版本定位和返回恢复，更新 [工作台使用说明](../../README.md#查找阅读与复用)。
- 构建、124 项自动化测试、10 组浏览器脚本、15 个独立验收用例和 OpenSpec 严格校验均通过。浏览器使用隔离资料库、模拟触屏和测试剪贴板，未进行真机或真实安装验证。
- 原件与个人副本分开管理。无需迁移，已运行的旧服务需要重启后才能使用新接口。

## 上下文索引

- [素材索引](context/_INDEX.md)
- [产品规格与有效验收标准](spec/PRD.md)
- [技术方案](design/TECH_DESIGN.md) · [图解](design/TECH_DESIGN.html) · [方案评审](review/design_review.md)
- [代码评审](review/code_review.md) · [验收计划与实测](test/TEST_PLAN.md)
- [实施任务](../../openspec/changes/upgrade-playbook-v2-2/tasks.md)
