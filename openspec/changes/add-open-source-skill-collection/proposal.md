# Proposal

**从 GitHub 收藏开源 Skill** · 已实施

## Why

看到值得研究的 Skill 时，用户希望先保存一份能离线阅读的完整源码，之后再决定直接使用或改成自己的版本。目前工作台的加星依赖已有资产，本机扫描也无法从一个 GitHub 仓库挑选多个包。

## What Changes

- 在「资产库 → Skills」增加「开源收藏」。粘贴 GitHub 公开仓库链接后勾选一个或多个 Skill，粘贴具体 Skill 目录链接则直接预览该包。
- 确认后将选中的完整目录、来源路径、固定提交、许可证资料和收藏时间保存到可纳入 Git 的 `open-source-skills/`。保留原文件，工作台不自动暂存、提交或推送。
- 按名称、来源、标签或个人备注找回收藏，离线查看说明、文件树和文本源码。收藏不占用个人 Skill 名称，也不改变首页常用资产。
- 直接从收藏同步到选定的本机工具，或另行收录到 `skills/` 形成可编辑副本。两条路径独立确认，保留差异预览、共享目录提示和逐项覆盖保护。

首版仅支持公开 GitHub 仓库。暂不接入私有仓库、其他托管平台、Skill 市场、后台更新或上游版本管理。不执行第三方脚本，不安装依赖。

## Capabilities

### New Capabilities

- `github-skill-collection` — 解析来源、选择 Skill、保存可追溯的完整快照，管理备注并离线阅读。
- `collected-skill-use` — 从本地收藏直接同步到工具或收录为独立个人副本，保护来源和已有目标。

### Modified Capabilities

## Impact

| 范围 | 计划影响 |
| --- | --- |
| [工作台](../../../web/src/) | 新增收藏入口、选择预览、源码阅读与两种复用操作，保留现有加星与本机扫描 |
| [本机服务](../../../web/server/) | 调用本机 Git 匿名浅克隆公开仓库，提供本地快照接口，将新来源接入[已有多目标分发流程](../support-multi-tool-skill-sync/specs/skill-distribution/spec.md) |
| 仓库 | 增加独立源码目录，仓库体积会增长，源码、许可文件和备注可能随 Git 分享，确认前提示检查 |
| [测试](../../../web/tests/)与[使用说明](../../../README.md) | 用模拟远端和临时目录覆盖收藏、离线使用、冲突与失败恢复，补充操作边界 |

[设计](design.md) · [收藏规格](specs/github-skill-collection/spec.md) · [复用规格](specs/collected-skill-use/spec.md) · [任务](tasks.md)
