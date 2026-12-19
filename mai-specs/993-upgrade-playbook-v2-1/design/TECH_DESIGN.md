# 文档检索与结果分类技术方案

[需求简报](../BRIEF.md) · [有效 PRD](../spec/PRD.md) · standard · [项目模板](../../_templates/TECH_DESIGN.tmpl.md) · 基线 f38e331 加上未提交的 V2 工作区

## 需求依据与验收

复用 [V2.1 设计输入](../../../openspec/changes/upgrade-playbook-v2-1/design.md) 和 [28 项任务](../../../openspec/changes/upgrade-playbook-v2-1/tasks.md)。行为按 PRD 第 9 节 D1.1–D6.2、R1.1–R6.2 验收。本方案明确这些行为如何接入 V2 的列表、阅读位置和分类授权。

## 1. 方案概述

### 1.1 目标和原则

浏览无新增磁盘工作。搜索按需取片段，阅读按当前完整包核对版本，分类只修改正式入口的指定字段。浏览器控制可见集合和短期选择，服务端决定哪些文件可读、可写。继续使用现有 Markdown、本机进程和浏览器偏好。

### 1.2 整体架构

```text
页面 + 筛选 → 候选资产 → 入口匹配 ────────────┐
                 ↓                            ↓
            个人包入口 → 本机只读查询 → 按入口路径合并
                                      ├→ 片段 → 版本核对 → 原文
                                      └→ 勾选 → 分类预览 → 确认
```

### 1.3 关键决策

| 取舍 | 原因 | 代价与替代 |
|---|---|---|
| 只在查找时按批启动受限工作线程 | 目录检查、文件摘要和 Markdown 解析为同步操作。8 MiB 文件不应阻塞其它本机请求 | 每批有启动成本。取消即终止，测量后再考虑复用线程。全量索引增加清理和迁移负担 |
| 区分检索清单和完整包快照 | 复用目录安全检查，查找时跳过脚本、图片等正文 | 打开时再付一次完整清单成本。入口版本无法单独证明附件未变 |
| 选择由结果页上层拥有 | V2 结果组件在阅读和视图切换时会卸载 | 内存中多维护一份路径和版本清单。退出清空，不新增跨库偏好 |
| 保留独立的预览与确认 | 取消和冲突可复用已验证过的操作协议 | UI 需同时显示隐藏、无变化、受阻和更新数量。无新写接口 |

## 2. 详细设计方案

### 2.1 检索契约

在 [main.mjs](../../../web/server/main.mjs) 注册同源 `POST /api/assets/skill-document-search`。沿用 Host、Origin、JSON 和 4 MiB 上限。调用端仅传非空关键词和一批正式入口引用。按入口版本核对实际磁盘归属，拒绝包外路径、任意文件参数与空范围。只回传库内相对路径、片段、匹配词序号、版本和受阻原因。格式错误 400，来源拒绝 403，续查失效 409，个别包受阻保留其余结果。

```ts
type EntryRef = {path: string; revision: string}
type Query = {query: string; items: EntryRef[]; cursor?: string}
type Position = {
  offset: number; length: number; line: number; bodyLine?: number
  section?: string; title?: boolean; snippet: string
}
type DocumentHit = {
  path: string; file: string; documentVersion: string; matched: number[]
  positions: Position[]; more?: string
}
type Page = {documents: DocumentHit[]; issues: {path: string; reason: string}[]; next?: string}
```

- 主查询按批读取目录，单次限制扫描数量和响应体积。`next` 续查剩余文件，前端自动取完才能判定范围完整。单文件密集命中按上下文聚合，`more` 仅在展开更多位置时续查，文档是否命中已在首批依据全部词判断。
- 续查标记只在本机服务内存中有效，绑定输入、下一位置和版本。过期、跨查询或版本变化要求重查。不记录正文、搜索日志或确认令牌。中断连接取消未完成工作，关闭服务释放工作线程。
- `POST /api/assets/skill-file` 在现有入口、整包版本和文件名之外可传 `documentVersion`。检索与打开使用同一条版本计算规则。旧请求保持原形。现有分类端点、同步范围和文件格式不变。

**实现参数。** [服务入口](../../../web/server/skill-document-search.mjs)允许每次 1–32 个个人包，界面每批取 16 个，输入停顿 160 ms 后发起。为限制逐词扫描成本，单次文档请求最多 128 个不同关键词、4096 个 UTF-16 码元。超限返回明确原因，保留入口结果。最多 2 个扫描线程和 32 个排队请求，队列满时返回 429。断连同时设置共享取消标记并终止线程，排队中的请求直接移除。

[文档扫描](../../../web/server/document-scan.mjs)每页最多检查 32 份候选文档，每个文件最多返回 6 个片段。命中文档累计约 256 KiB 后转入下一页，单份文档结果不拆成半条。原文位置使用 UTF-16 下标，行号从 1 开始。只有路径命中时偏移为 -1、行号为 0。续查标记限 10 分钟，进程重启即失效。

### 2.2 模块与状态

**候选与片段。** 将 [Lookup.tsx](../../../web/src/Lookup.tsx) 的页面和筛选条件与关键词匹配分开。入口字段、标题排序和无词历史顺序不变。用当前库、查找范围、输入、候选版本和刷新轮次隔离异步请求。输入法确认后合并请求，取消旧轮次，丢弃迟到响应。按入口展示命中路径和章节，纯文本高亮。标签、描述、场景等仍由入口解释。入口结果立即可见，受阻后提供重试，旧服务提示重启。

**结果与反馈。** [关键词归并](../../../web/shared/keywords.mjs)按入口完整路径汇总，[文档结果](../../../web/src/DocumentSearch.tsx)区分检索进度与打开失败。未查完不报最终数量。查找不完整时保留已知条目，打开失败时在片段旁提供重试。重新获得窗口焦点后，刷新只为同一查询、同一文件版本保留已展开位置。返回时等待目标出现，若已有键盘、指针或焦点操作则停止自动定位。额外场景和验证见[评审复验](../review/code_review.md)。

**读取。** 在 [trees.mjs](../../../web/server/trees.mjs) 复用目录遍历、同名冲突和普通单链接文件检查。仅对允许的文本打开描述符并校验读前后身份。与 [trash.mjs](../../../web/server/trash.mjs) 共用文本边界。Markdown 复用 [markdown.mjs](../../../web/shared/markdown.mjs) 的正文和标题顺序，保留原始字符偏移。每个片段按位置而非标题字符串标识。原文超出渲染限制、前导内容或路径命中均有确定落点。源码只拆目标附近，不为大文件逐行造节点。

**导航。** 点击片段先取 `assets/files`，带文档版本读 `assets/skill-file`。成功后一次性进入 [Navigation.ts](../../../web/src/Navigation.ts) 的文件位置，只记录所属 Skill。正文仅在活动阅读器内存中复用。公开地址仍为入口，浏览器导航仅附相对路径、版本和数字位置。前进重新读，后退恢复原查询、展开、视图、滚动和焦点。异步完成时检查当前轮次和主动焦点，不能顶掉后续操作。

**整理。** [选择状态](../../../web/src/Selection.tsx)保存入口引用集合，[结果区](../../../web/src/Discovery.tsx)使用当前可见范围计算三态。当前可选项为合并后的全部正式资产。选择不自动跟随范围扩张，展示过期项。页面内临时阅读保留选择，离开整理或换库清空。首页及全库搜索只提供分类。删除保留资产库独立核对。

**关联。** [Scenes.tsx](../../../web/src/Scenes.tsx) 发起关联时保存原查询快照并预填单个场景。无过滤时从全部正式资产开始。管理候选按原偏好即时保存，分类输入只存在于当前表单。分类复用 [Classification.tsx](../../../web/src/Classification.tsx)、[FileReview.tsx](../../../web/src/FileReview.tsx) 和 [classification.mjs](../../../web/server/classification.mjs)。回到原结果刷新计数，保留空筛选。成功项不重试，失败项明确核对，写后不确定先检查磁盘。

### 2.3 生命周期与恢复

1. 查询在主路由接入响应关闭通知。每次只处理一页，限定并行线程数，取消时移出等待队列或终止当前线程。服务端只暂存分页所需的位置、查询指纹和版本，续查重新核对。先确认轮次再合入页面。尚未取完文件页禁用完整全选。用户展开单篇的额外片段不改变成员资格。
2. 预读响应只允许首次进入阅读器时在内存消费，切换位置后释放。浏览器前进重新取得目录、核对版本并读取附件。搜索时记住展开位置与触发控件标识，不能将片段、正文或选择写入导航快照。
3. 选择映射保留移走和版本不符的原引用，单列提示移除后核对重选。不能用当前列表重建选择。过期项不能进入删除流程，分类预览仍用原版本报告冲突。预览冻结当时的选择和隐藏标识，调整成员或输入需重新预览。

### 2.4 供评审的代码设计

以下是拟议伪代码，省略视觉布局、线程消息封装及既有错误转换。评审核对每个分支能否独立验证。

```ts
// Lookup 与文档检索。入口字段可以和同一篇共同满足所有词
if (aborted || round !== activeRound) return
const missing = words.filter(word => !entryMatches(note, word))
const eligible = documents.filter(doc =>
  doc.path === note.path && missing.every(word => hasWord(doc, word)))
if (!missing.length || eligible.length) mergeOnce(note, eligible)
publish(results, issues, !!next)
```

```ts
// 检索与点击都校验路径、身份、内容，入口始终使用库内完整路径
const entry = readVerifiedEntry(ref)
const doc = readVerifiedText(entry, relativeName)
const version = hash(JSON.stringify([ref.path, entry.revision, entry.directoryIdentity,
  relativeName, doc.identity, doc.digest]))
if (expected && expected !== version) throw conflictError()
if (opening && stillCurrent()) openDirectly(entry, doc, position)
```

```ts
// 操作仅针对点击时的集合。隐藏和需重新核对的选择必须可见
for (const item of currentFormal) {
  if (removeCurrent) selection.delete(item.path)
  else if (!selection.has(item.path)) selection.set(item.path, entryRef(item))
}
const preview = await previewClassification([...selection.values()], add, remove)
if (changedOrClosed) return cancel(preview.token)
if (userConfirmed && preview.count > 0 && !busy) await commitOnce(preview.token)
```

## 3. 风险评估

| 触发条件 | 风险及应对 | 核验 |
|---|---|---|
| 目录替换、文档过期或越界 | 拒绝无效读取，保留检索条件 | 只改附件、换同名包、链接、编码及大小边界 |
| 搜索迟到、部分失败 | 保留已找到的内容，明确当前可选范围 | 连续改词、局部失败重试和跨筛选勾选 |
| 预览中修改文件或重复提交 | 复用单次凭据和逐项检查，写后回读 | 第二窗口改动、取消及重放、未改内容按字节对照 |
| 布局变化使触发项消失 | 恢复到有效邻近控件或结果标题 | 键盘和窄屏触控跨页路径 |

## 4. 兼容性考量

服务和页面一起更新。旧端仍可请求原清单和附件，新端遇到旧服务保留入口搜索。回退先关掉进行中的预览、保存草稿。旧版可读取新确认的分类与附件，回退不撤销分类。不修改个人包结构，无后台索引或迁移。

## 5. 任务分解

| 原任务 | 依赖与改动 | 验收 |
|---|---|---|
| 1.1–1.5 | 新增只读检索，修改 main、trees、trash 与共享文本工具 | D1–D6 的文件与版本边界 |
| 2.1–2.5 | 接入 Lookup、Dashboard、Discovery 与搜索状态 | D1–D3、D5、D6 |
| 3.1–3.4 | 调整 Navigation、PersonalSkill、Reader | D3–D6、R6 |
| 4.1–4.5 | 在 main 和结果区接入独立选择 | R1、R2、R4、R6 |
| 5.1–5.6 | 接通场景与分类，更新使用说明 | R3–R6 |
| 6.1–6.3 | 新增隔离浏览器回归，接入根目录脚本，检查 V2 兼容 | 全部 26 个场景与原回归 |
