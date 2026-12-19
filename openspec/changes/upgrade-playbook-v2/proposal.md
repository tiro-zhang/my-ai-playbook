# Proposal

**AI Playbook V2.0 · 从找到经验到用上完整 Skill**　评审草案

## Why

用户搜到制作方法后，仍要离开工作台查看配套模板，回到资产列表重新选包才能同步。刚收录的内容如果还没分类，下次也很难从首页的固定场景找回。

**现状依据**　2026-12-19 只读核对本机资产索引和页面实现。9 项正式资产中有 8 个 Skill，其中 5 个共引用 12 份包内 Markdown，个人库目录只展示文件信息。资产库在搜索框之前列出 11 个管理入口。首页 5 个预设场景中有 4 个匹配数为零。该样本用于解释优先级，验收使用独立的虚构数据。

## What Changes

- **在当前 Skill 内完成阅读和同步。** 从正文链接或文件树打开包内模板、指南和文本源码，保留阅读位置。区分复制入口源码与同步完整包。由用户主动核对工具副本，直接从详情发起当前包的同步预览。
- **让资产库先展示内容。** 桌面按分类、列表、详情组织。搜索和筛选靠近结果，导入、组合、批量操作及工具管理按用途分组。窄屏逐层进入和返回，保留用户的筛选与选中位置。
- **让场景随资产变化。** 首页优先显示有内容的场景，提供「未设场景」入口。支持自定义场景、调整顺序、批量增减场景和标签。收录成功后可继续分类，两个动作独立确认。

**评审用例（虚构）**　用户给一个视频制作 Skill 和一篇规则添加「短片制作」场景。回到首页，点该场景看到两项，打开 Skill 查看分镜模板，返回原段落后选择「同步此 Skill」。核对目标差异并取消，工具目录不变，仍停留在原文。整个过程无需到文件系统找模板，也无需再选一次包。

**本期边界**　不引入资产集合、使用反馈与版本历史，不自动分类、执行脚本或判断工具运行状态。包内文件只读，仍以整个 Skill 为一项资产。既有资料无需迁移。

## Capabilities

### New Capabilities

- `personal-skill-reader` — [个人 Skill 阅读与复用](specs/personal-skill-reader/spec.md)，覆盖包内导航、内容预览、复制范围和当前包同步。
- `asset-library-navigation` — [资产库导航](specs/asset-library-navigation/spec.md)，覆盖布局、操作归属和跨页面返回。
- `scene-management` — [场景管理](specs/scene-management/spec.md)，覆盖动态入口、个人排序和可核对的批量分类。

### Modified Capabilities

无。当前正式规格库为空。本次沿用已有变更的[资产阅读](../upgrade-playbook-management/specs/asset-reading/spec.md)、[分类约定](../upgrade-playbook-management/specs/practice-metadata/spec.md)和[分发授权](../support-multi-tool-skill-sync/specs/skill-distribution/spec.md)，不改写这些变更。

## Impact

| 范围 | 拟议影响 |
| --- | --- |
| [工作台](../../../web/src/) | 调整首页、资产列表、阅读页及现有同步面板的进入和返回方式 |
| [本机服务](../../../web/server/) | 按需读取包内文件，补充批量分类预览与确认，沿用现有目录权限、版本检查和写入流程 |
| [Markdown 约定](../../../templates/README.md) | 场景和标签随文件携带，场景顺序留在本机。只浏览不会重写资产 |
| [验收](../../../web/tests/) | 在隔离库验证完整任务、失败恢复、键盘和窄屏操作，无需外部服务或新增依赖 |

[设计与取舍](design.md) · [实施与验收任务](tasks.md)
