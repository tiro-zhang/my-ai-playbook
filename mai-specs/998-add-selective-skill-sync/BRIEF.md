# 998: 选择同步 Skill 与资产回收站

| 项 | 值 |
|---|---|
| Phase | done |
| Profile | standard |
| 优先级 | P1 |
| 负责人 | ricky.zhang |
| 目标日期 | 待填 |
| 涉及子系统 | web,templates,README |

## 一句话描述

按需收录或导出完整 Skill，支持六类资产删除、恢复与彻底删除

## 背景

沿用已确认的 OpenSpec 变更 add-selective-skill-sync，保留原件、本机副本及用户整理信息

## 关键决策

采用 standard 完整流程。[PRD](spec/PRD.md)登记有效验收条件，引用已确认的两份 OpenSpec 规格。按[原任务](../../openspec/changes/add-selective-skill-sync/tasks.md)逐项实施，代码以[工作区文件指纹](context/baseline.sha256)为基线，实际验收使用临时目录。

## 上下文索引

- [素材索引](context/_INDEX.md)
- [技术方案](design/TECH_DESIGN.md) · [图解](design/TECH_DESIGN.html) · [方案评审](review/design_review.md)
- [测试计划与业务验收](test/TEST_PLAN.md) · [代码复评](review/code_review.md) · [评审版本](context/reviewed.sha256)
- [资产库入口](review/evidence/desktop-library.png) · [扫描与目录预览](review/evidence/desktop-scan.png) · [覆盖预览](review/evidence/desktop-compare.png) · [回收站](review/evidence/mobile-trash.png)

## 进度

2026-12-17 完成 37 项实施任务。两份规格共 20 条验收标准、48 个场景。构建、41 项开发测试、三套浏览器回归及 15 组独立验收均通过。方案和代码复评无未关闭的阻断项。

本机工作台已重新加载。Chrome 只读检查确认 [4321 资产库](http://127.0.0.1:4321/#all)和 [4322 资产库](http://127.0.0.1:4322/#all)均显示新增入口，静态资源与构建一致，打开页面不触发扫描或写入。原型端口 4323 未改动。

实际收录、导出、移入、恢复与彻底删除仅在临时库和虚构用户目录验收。覆盖前请先核对将被移除的内容，见[使用说明](../../README.md)。未用实体手机验证，未执行或加载包内脚本。
