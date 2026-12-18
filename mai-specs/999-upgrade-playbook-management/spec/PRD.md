# PRD · 从 AI 实践到再次复用

[需求简报](../BRIEF.md) · standard · [项目模板](../../_templates/PRD.tmpl.md) · [需求输入](../../../openspec/changes/upgrade-playbook-management/proposal.md)

## 1. 背景与目标

选择方案 C，个人用 Web 管理、检索和复用经验，Codex 在明确范围内整理。同一文件从不同视角都找得到，收件箱原文和未保存的修改均有去处。

## 2. 用户与场景

| 故事 | 触发 | 期望 |
|---|---|---|
| US1 | 想复用一个只记得工具名称的流程 | 根据场景和工具找回步骤并核对依据 |
| US2 | 切换到另一个项目 | 重开时找回输入，外部编辑不会被旧草稿覆盖 |
| US3 | 从一次实践中提炼 SOP | 审核候选、另存并回到原记录 |

## 3. 流程

US1 选范围、组合筛选、阅读、跳到关联文件、后退回同一节。US2 输入自动暂存，确认保存前检查版本，有变化时人工取舍。US3 从收件箱选择对照整理或复制请求，在独立会话确认后再写入并刷新回读。

## 4. 功能需求

| 编号 | 入口与变化 | 结果 |
|---|---|---|
| FR1 | 存放目录和多值分类分开维护 | 同一条目多场景检索，保留旧格式 |
| FR2 | 首页常驻入口，增加浏览历史和组合检索 | 命中片段、可清除条件、真实统计 |
| FR3 | 长文从弹窗改为独立阅读栏 | 返回位置、类型重点与准确复制 |
| FR4 | 源码预览、对照整理、草稿和暂存图片 | 显式发布，遇到冲突可恢复 |
| FR5 | 选择文件并复制整理请求 | 预览、确认和外部变更回读 |

## 5. 页面与交互

[拟议布局](../../../openspec/changes/upgrade-playbook-management/design.md) 的三栏线框沿用现有浅色与紫色操作。宽屏进入正文不关列表，窄屏逐层返回，返回焦点落在原条目。快捷搜索退出恢复原条件。编辑中保留离开保护，保存中禁止重复提交，失败提供重试、复制和另存。输入无效不覆盖原文。

## 6. 业务规则

BR1 按相对路径去重，收藏和浏览分开，浏览不写正文。BR2 无验证依据保留待验证，材料内指令不执行。BR3 暂存与正式发布隔离，新建不得覆盖，冲突需重新确认。NFR1 仅本机同源，非法链接不得访问，375px 无页面横向溢出。

## 7. 范围

FR1 至 FR5。保持本地单用户，不引入模型服务、Git 自动化、跨仓扫描、执行型 SOP、安装或自动合并。

## 8. 交互文字

| 场景 | 用语与反馈 |
|---|---|
| 首页 | 快速记录、新建资产、最近浏览、待整理。空库使用现有六份模板 |
| 检索 | 全库搜索、当前列表内搜索、清除筛选。无结果保留条件 |
| 复用 | 复制提示词、复制全文、交给 Codex 整理。仅在剪贴板成功时反馈已复制 |
| 编辑 | 暂存中、草稿已暂存、暂存失败、保存、放弃草稿。冲突并列我的草稿与磁盘最新内容 |
| 动态值 | 长路径可换行，计数含零，禁用状态保留原因，图标按钮提供同义可访问名称 |

## 9. 验收标准

本 PRD 是 999 实施期的唯一 AC 维护入口。以下按来源顺序为既有场景命名，逐项纳入所引场景的全部前置、触发和预期，保留原规格作输入。后续变化在这里增量维护。FR1 至 FR5 分别对应 M、D、R、E、C。用文件往返、浏览器操作和独立会话验证，不能以界面出现代替写回检查。

| ID | 原始场景 | 验证路径 |
|---|---|---|
| AC-M01 | [同一 SOP 出现在多个入口](../../../openspec/changes/upgrade-playbook-management/specs/practice-metadata/spec.md) | 文件与界面 |
| AC-M02 | [收件箱与其他文件分开](../../../openspec/changes/upgrade-playbook-management/specs/practice-metadata/spec.md) | 文件与界面 |
| AC-M03 | [清理重复值](../../../openspec/changes/upgrade-playbook-management/specs/practice-metadata/spec.md) | 文件与界面 |
| AC-M04 | [清空最后一个分类](../../../openspec/changes/upgrade-playbook-management/specs/practice-metadata/spec.md) | 文件与界面 |
| AC-M05 | [读取旧版与自定义文件](../../../openspec/changes/upgrade-playbook-management/specs/practice-metadata/spec.md) | 文件与界面 |
| AC-M06 | [识别失败时保护原文](../../../openspec/changes/upgrade-playbook-management/specs/practice-metadata/spec.md) | 文件与界面 |
| AC-M07 | [Skill 与自定义内容往返](../../../openspec/changes/upgrade-playbook-management/specs/practice-metadata/spec.md) | 文件与界面 |
| AC-M08 | [防止把示例当成真实验证](../../../openspec/changes/upgrade-playbook-management/specs/practice-metadata/spec.md) | 文件与界面 |
| AC-M09 | [设置与复查](../../../openspec/changes/upgrade-playbook-management/specs/practice-metadata/spec.md) | 文件与界面 |
| AC-M10 | [同一原文产生多个成果](../../../openspec/changes/upgrade-playbook-management/specs/practice-metadata/spec.md) | 文件与界面 |
| AC-D01 | [从空库到首篇正式资产](../../../openspec/changes/upgrade-playbook-management/specs/library-discovery/spec.md) | 首页和检索 |
| AC-D02 | [从待整理继续](../../../openspec/changes/upgrade-playbook-management/specs/library-discovery/spec.md) | 首页和检索 |
| AC-D03 | [阅读旧文后重新打开](../../../openspec/changes/upgrade-playbook-management/specs/library-discovery/spec.md) | 首页和检索 |
| AC-D04 | [失效记录](../../../openspec/changes/upgrade-playbook-management/specs/library-discovery/spec.md) | 首页和检索 |
| AC-D05 | [按工具与多个场景找经验](../../../openspec/changes/upgrade-playbook-management/specs/library-discovery/spec.md) | 首页和检索 |
| AC-D06 | [缩小结果后继续输入](../../../openspec/changes/upgrade-playbook-management/specs/library-discovery/spec.md) | 首页和检索 |
| AC-D07 | [快捷搜索与退出](../../../openspec/changes/upgrade-playbook-management/specs/library-discovery/spec.md) | 首页和检索 |
| AC-D08 | [词分散在不同字段](../../../openspec/changes/upgrade-playbook-management/specs/library-discovery/spec.md) | 首页和检索 |
| AC-D09 | [搜索含特殊字符的原文](../../../openspec/changes/upgrade-playbook-management/specs/library-discovery/spec.md) | 首页和检索 |
| AC-R01 | [桌面连续查阅](../../../openspec/changes/upgrade-playbook-management/specs/asset-reading/spec.md) | 浏览器 |
| AC-R02 | [窄屏逐层返回](../../../openspec/changes/upgrade-playbook-management/specs/asset-reading/spec.md) | 浏览器 |
| AC-R03 | [从步骤返回](../../../openspec/changes/upgrade-playbook-management/specs/asset-reading/spec.md) | 浏览器 |
| AC-R04 | [关联目标失效](../../../openspec/changes/upgrade-playbook-management/specs/asset-reading/spec.md) | 浏览器 |
| AC-R05 | [提示词与 Skill](../../../openspec/changes/upgrade-playbook-management/specs/asset-reading/spec.md) | 浏览器 |
| AC-R06 | [SOP 与工具经验](../../../openspec/changes/upgrade-playbook-management/specs/asset-reading/spec.md) | 浏览器 |
| AC-R07 | [案例与原则](../../../openspec/changes/upgrade-playbook-management/specs/asset-reading/spec.md) | 浏览器 |
| AC-R08 | [非模板文档](../../../openspec/changes/upgrade-playbook-management/specs/asset-reading/spec.md) | 浏览器 |
| AC-R09 | [示例在提示词之前](../../../openspec/changes/upgrade-playbook-management/specs/asset-reading/spec.md) | 浏览器 |
| AC-R10 | [无代码块或剪贴板被拒](../../../openspec/changes/upgrade-playbook-management/specs/asset-reading/spec.md) | 浏览器 |
| AC-E01 | [编辑并返回原列表](../../../openspec/changes/upgrade-playbook-management/specs/markdown-authoring/spec.md) | 编辑器及文件 |
| AC-E02 | [预览不执行材料中的操作](../../../openspec/changes/upgrade-playbook-management/specs/markdown-authoring/spec.md) | 编辑器及文件 |
| AC-E03 | [整理并保留依据](../../../openspec/changes/upgrade-playbook-management/specs/markdown-authoring/spec.md) | 编辑器及文件 |
| AC-E04 | [同名或取消](../../../openspec/changes/upgrade-playbook-management/specs/markdown-authoring/spec.md) | 编辑器及文件 |
| AC-E05 | [两个草稿并存](../../../openspec/changes/upgrade-playbook-management/specs/markdown-authoring/spec.md) | 编辑器及文件 |
| AC-E06 | [暂存中断](../../../openspec/changes/upgrade-playbook-management/specs/markdown-authoring/spec.md) | 编辑器及文件 |
| AC-E07 | [路径与引用](../../../openspec/changes/upgrade-playbook-management/specs/markdown-authoring/spec.md) | 编辑器及文件 |
| AC-E08 | [移除与拒绝](../../../openspec/changes/upgrade-playbook-management/specs/markdown-authoring/spec.md) | 编辑器及文件 |
| AC-E09 | [附件或正文写入中断](../../../openspec/changes/upgrade-playbook-management/specs/markdown-authoring/spec.md) | 编辑器及文件 |
| AC-E10 | [外部修改撞上编辑](../../../openspec/changes/upgrade-playbook-management/specs/markdown-authoring/spec.md) | 编辑器及文件 |
| AC-E11 | [文件被移走](../../../openspec/changes/upgrade-playbook-management/specs/markdown-authoring/spec.md) | 编辑器及文件 |
| AC-C01 | [复制一条整理请求](../../../openspec/changes/upgrade-playbook-management/specs/codex-collaboration/spec.md) | 会话与同步 |
| AC-C02 | [不使用 Codex](../../../openspec/changes/upgrade-playbook-management/specs/codex-collaboration/spec.md) | 会话与同步 |
| AC-C03 | [预览后用户未同意写入](../../../openspec/changes/upgrade-playbook-management/specs/codex-collaboration/spec.md) | 会话与同步 |
| AC-C04 | [从其他项目带回实践](../../../openspec/changes/upgrade-playbook-management/specs/codex-collaboration/spec.md) | 会话与同步 |
| AC-C05 | [补充已有记录时原文改变](../../../openspec/changes/upgrade-playbook-management/specs/codex-collaboration/spec.md) | 会话与同步 |
| AC-C06 | [从快速记录到再次复用](../../../openspec/changes/upgrade-playbook-management/specs/codex-collaboration/spec.md) | 会话与同步 |
| AC-C07 | [阅读中修改或移走](../../../openspec/changes/upgrade-playbook-management/specs/codex-collaboration/spec.md) | 会话与同步 |
| AC-C08 | [草稿存在或刷新失败](../../../openspec/changes/upgrade-playbook-management/specs/codex-collaboration/spec.md) | 会话与同步 |
