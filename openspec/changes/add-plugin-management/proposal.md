# Proposal

## Why

插件内的多项能力属于同一版本，按单个 Skill 扫描会失去来源，也会漏掉仅提供服务的插件。用户需要离线留存、独立提取和按目标安装。

## What Changes

在资产库增加插件库，支持三款工具、指定目录和公开 GitHub 快照，提供批量收录、查阅、分类、提取 Skill 与安装预览。沿用原有 Skill 目录限制。详见 [992 产品规格](../../../mai-specs/992-add-plugin-management/spec/PRD.md)。

## Capabilities

### New Capabilities

- `plugin-library` 管理来源、完整快照、阅读与独立提取。
- `plugin-installation` 向兼容工具同步所选版本并核验。

### Modified Capabilities

## Impact

扩展 web 本机服务和管理菜单，复用 Git 读取、文件核对和个人收录。插件库留在本机，只有单独确认安装才会触及工具市场及配置。无需新增包依赖。
