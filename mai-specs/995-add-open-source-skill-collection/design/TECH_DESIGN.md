# GitHub 开源 Skill 收藏技术方案

standard · [模板](../../_templates/TECH_DESIGN.tmpl.md) · [Feature](../BRIEF.md)

## 需求依据与验收

[PRD AC-01 至 AC-06](../spec/PRD.md) 为唯一验收源。[OpenSpec 方案](../../../openspec/changes/add-open-source-skill-collection/design.md) 定义交互、目录结构、限额与回退策略，本页补充实施契约。

## 1. 方案概述

把联网获取、离线保存和个人复用隔离。新增 github-skills.mjs 负责公开来源解析，skill-collection.mjs 负责计划与存储，SkillCollection.tsx 使用既有 Dialog。SkillSync 接收可选的只读收藏来源，沿用现有目标确认界面和文件事务。

## 2. 详细设计方案

### 2.1 核心结构与接口

- 以 owner/repo 和目录确定身份，按固定提交读树和内容。[Git 读取模块](../../../web/server/shallow-git.mjs) 在独立临时裸库中浅拉取一个提交。只允许匿名 HTTPS 访问 github.com，分支和标签先解析为对象 ID。用 ls-tree 列目录，cat-file 批量读取文件并核对长度、对象 ID 和内容。测试可注入 Git 命令执行器。
- 同源 JSON POST /api/skill-collection/ 下 discover 返回短期选项，preview 只接受候选凭据和标识集合。commit 单次消费预览，按项报告。cancel 撤销预览。release 在更换链接或退出时释放临时库，全部成功或候选满 10 分钟也会释放。list、read、notes 仅接受本地键及已登记的文件或备注字段。复用操作另设 use/preview、diff、commit、cancel 子通道，绑定方向和快照。
- 文件树保存相对路径、摘要、尺寸及执行位。先读取 source.json 并核对身份，再验证 package 和 licenses 目录快照。notes.json 独立做版本比较。隐藏、链接和非法目录不能用于指定任意磁盘路径。

### 2.2 配置

解析要求本机 PATH 中有 Git。无需令牌或数据库。Git 仅操作临时裸库，工作台不修改个人仓库的 Git 索引。网络超时及大小约束按 OpenSpec 方案执行。

### 2.3 状态和失败

链接解析后进入候选选择，核对后进入一次性确认。返回选择或关闭撤销原计划。仅解析时联网，确认时从临时库提取所选包。发布前持有项目锁，检查旧项和目录身份，在同一文件系统组装独立目录并只向空位置发布，逐项读回。进程中断时不把暂存目录当成收藏。

### 2.4 代码设计与评审修订

| 调用点 | 输入与不变量 | 失败路径 |
| --- | --- | --- |
| discover / download | 验证路径和文件模式，按 Git 对象标识校验字节，拒绝截断和替代指针 | 失败项不发布 |
| local / read | 服务端由来源键定位，只读清单内普通文件，显示时按纯文本处理 | 条目报错，其他项仍可读 |
| preview / inspect | 独立确认通道，收藏键只能解析成只读包根，目标受原 registry 约束 | 不接受客户端路径或跨来源借权 |
| compare / publish | 直接同步原字节，个人收录检查保留注释冲突，复查摘要与权限后逐目标写入 | 失效须重核，失败恢复或保留现场 |

直接使用时让原始入口绕过个人库管理文本转换，差异和写入用同一组字节。收录时如第三方提供会被识别成库内状态的注释，阻止误认并说明原因。已有个人分类和验证依据留在副本。普通工具分发仍只接受个人库。

## 3. 风险评估

不信任远端文件名、脚本或来自 Git 检出的清单。联网失败与服务端校验失败分开反馈。备注不随包分发。包外许可可查看，外部运行依赖不保证可用。

## 4. 兼容性

旧版忽略收藏目录，回退前核对暂存区。收藏不参与原有星标、计数和本机扫描。使用测试临时库，避免触碰真实安装。

## 5. 任务分解

[任务清单](../../../openspec/changes/add-open-source-skill-collection/tasks.md) 第 1 组覆盖 AC-01，第 2 组覆盖 AC-02/03，第 3 组覆盖 AC-04/05，第 4 组覆盖 AC-06。
