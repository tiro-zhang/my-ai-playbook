# Proposal

**插件库独立页面 · 方案 B**

## Why

插件可能包含多个 Skill，也可能只提供 MCP 服务。现在用户要从 Skills 快捷区或「管理」菜单打开弹窗，阅读插件文件和比较不同版本时缺少独立的浏览位置。

## What Changes

- 在资产库侧栏的「扩展管理」分组增加「插件库」，窄屏从「分类」面板进入。移除 Skills 快捷区中的「插件库」，保留「管理 → 插件库」通往同一页面。
- 在主内容区提供插件列表和详情页。按版本展示本机快照，支持独立搜索、分类筛选、查看能力与文件、编辑备注。返回列表时保留查找条件和位置。
- 列表提供「扫描插件」，原「导入 → 扫描插件」也可用。详情保留「提取 Skill」和「安装与同步」。沿用各自的预览、确认及结果反馈。
- 沿用八类个人资产的检索与计数规则。插件快照不进入全库搜索、个人资产统计或回收站。只有确认提取的个人副本按现有 Skill 规则管理。

## Capabilities

### New Capabilities

- `plugin-library-navigation` 规定插件库入口、列表与详情之间的切换、返回位置、操作完成后的去向，以及与个人资产的边界。

### Modified Capabilities

## Impact

- **前端**　调整[资产库侧栏和菜单](../../../web/src/Discovery.tsx)、[页面装配](../../../web/src/main.tsx)、[导航](../../../web/src/Navigation.ts)和[插件界面](../../../web/src/Plugins.tsx)，补充窄屏和键盘操作。
- **接口与数据**　复用[插件服务](../../../web/server/plugin-library.mjs)和本机 `.playbook/plugins/`。保留既有快照、备注和安装方式，无需迁移、修改 API 或新增依赖。
- **验收**　更新 [README](../../../README.md) 入口说明和[浏览器回归](../../../web/tests/plugins.mjs)。已有[插件管理需求](../../../mai-specs/992-add-plugin-management/spec/PRD.md)中的扫描、提取和安装规则继续适用。

[功能规格](specs/plugin-library-navigation/spec.md) · [技术设计](design.md) · [实施任务](tasks.md)
