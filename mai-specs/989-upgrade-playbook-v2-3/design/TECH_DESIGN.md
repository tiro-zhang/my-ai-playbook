# 资产关联与场景化组合技术方案

[需求简报](../BRIEF.md) · [有效需求与 AC](../spec/PRD.md) · standard · [模板](../../_templates/TECH_DESIGN.tmpl.md) · main 1b1b1ed 加工作区 V2.2

## 需求依据与验收

以 PRD 第 9 节 R1–R4、T1–T8 为准。复用[已讨论的设计](../../../openspec/changes/upgrade-playbook-v2-3/design.md)，下文明确接口、交互与失败处理。按[既有任务清单](../../../openspec/changes/upgrade-playbook-v2-3/tasks.md)追踪实施。

## 1. 方案概述

工作台里保存两份独立的关系记录。详情从关联对和组合成员推导反查，场景按名称聚合组合。临时清单和配套阅读共用现有工作台，不给原文加 ID，不改自动推荐和场景计数。

| 决策 | 理由与代价 | 评审重点 |
|---|---|---|
| 关联、组合各一个文件 | 无双端提交，局部损坏互不阻塞。文件级修订冲突需重读 | 保留旧记录，不盲目覆盖 |
| 用版本化引用 | 不保存源文，外部重建或改名要人工核对 | 旧引用和本次许可不能继承 |
| 本次选择放在内存 | 复用现有复制核对和实际阅读入口。刷新放弃临时状态 | 返回焦点、库切换、断连 |
| 按需读插件 | 场景计数无需扫描快照。详细清单需额外核对 | 锁定来源，不依赖展示名 |

## 2. 详细设计

### 2.1 数据与请求

`.playbook/relationships.json` 与 `.playbook/scene-combinations.json` 各自含格式号和记录数组。修订由服务端从落盘记录计算。个人版本包含内容和文件身份，文字沿用 `copyRevision`，其他入口增加相同粒度的核对值。插件 ID 已包含来源和内容摘要。打开前还要核对名称与版本，记录错配和损坏快照只影响该项。字段示意如下。

```ts
type PersonalRef = { path: string; version: string; generation: number }
type PluginRef = { plugin: string; name: string; version: string }
type Pair = [PersonalRef, PersonalRef]
type Combination = {
  id: string
  scene: string
  name: string
  materials: PersonalRef[]
  companions: (PersonalRef | PluginRef)[]
}
```

沿用 `web/server/main.mjs` 的同源校验、体积上限和错误结构。两类只读列表用 GET 传入 libraryId，避免启动时发起 POST。核验快照和显式变更用 POST JSON。所有操作校验 libraryId。列表返回 revision 和 items，创建与修改返回新列表。无文件时仅返回空数据。写入使用读取时的修订值，过期返回 409，输入无效返回 400，读取失败可重试。

| 本机入口 | 约束与效果 |
|---|---|
| relationships/list、add、remove | 路径排序构成唯一键，建立时核对两端，解除仅匹配已存端点 |
| combinations/list、save、remove | 新建分配 ID，改删核对已有 ID 与读取时的修订。按 sceneKey 判重，保存时校验两个分组及成员身份 |
| combinations/resolve | 仅核验清单指定快照的来源、摘要和状态，失败逐项返回。个人入口由现有 library 读取 |
| plugins/list | 编辑器内主动选择插件时才加载可选快照，沿用已有列表与错误处理 |

### 2.2 模块与状态

- `web/server` 新增独立记录读写模块。复用 library、pluginLibrary.load、resolve、locked、atomic 及 exact。两类记录结构都验证输入和落盘值。损坏、未知格式、链接和非法路径不能解释为空库。按字段构造记录，避免写入预览或正文。
- `web/src` 在当前库维度维护两份可独立重试的列表。TaskLibrary 从两份定义分别建立双向和成员索引。Reader 由路径反查，Scenes 和 Discovery 展示选中场景入口，管理页将只有组合的场景一起排序。组合名称与特殊筛选状态分开。已保存定义、编辑副本、本次使用分别持有状态。
- 从 Composer 的普通临时模式打开保存表单，保留原面板供取消返回。使用已保存组合时，在进入现有核对面板前处理变化、缺失及勾选顺序。共享预览与剪贴板流程，不复制引用说明或配套项。
- 配套项沿用 Navigation、Reader、Plugins 进入详情，返回时恢复内存清单并重读。历史只携带导航定位信息，切库后销毁旧状态。关闭上层弹层恢复触发点。异步加载只接受当前请求，确认动作串行。

### 2.3 供评审的关键逻辑

下列伪代码描述拟新增逻辑，略去组件样式和响应序列化。

```text
save(input):
  require input.libraryId == currentLibrary
  under project lock:
    file = readAndValidateStore()
    require input.revision == file.revision
    previous = existingByIdOrNew(file, input)
    reject duplicate members, blank names, wrong groups, same-scene collisions
    for ref in input.members:
      if unchangedInSameGroup(previous, ref): keep original reference
      else: require selectedVersion(ref) == resolveCurrentMember(ref)
    atomicReplace(file, validatedDefinition, file.revision, file.identity)

use(saved, live):
  if missing(live): show unavailable, allow explicit exclusion
  if versionChanged(saved, live): require review, clear full-text approval
  if no selected text: disable preview
  else: pass ordered entries with the reviewed versions to Composer
  before clipboard: reread library, compare versions and preview exactly
```

复用旧引用只允许当前组合内同组、完整相同的引用。确认更新引用时用最新核对值，服务端再比一次。解除或删除不要求原件仍在。保存确认锁定编辑时修订，以免窗口重新聚焦时悄悄切换基线。冲突保留输入，提示重新读取，结果不明先查记录再重试。

清单交给 Composer 时传入本次已经核对的 Note 或对应版本，不按路径重新选取一个未经核对的版本。每次打开预览重新核对，退回清单即清除预览。列表只接收当前请求的响应。显式打开与窗口刷新相遇时，较早请求等待最新结果，避免清单和列表各用一版。写入期间如有并行读取，写完重读。丢失回包时提示用户先核对，切库后丢弃旧清单及未完成的复制。编辑、解除、删除各自固定开始时的修订，冲突后由用户明确重读。

## 3. 风险评估

| 风险 | 防护与验收 |
|---|---|
| 复用旧路径或同名插件 | 原样恢复、外部替换和双版本测试，异常成员不自动换绑 |
| 编辑、预览期间被改写 | 锁内复查、写入冲突及复制前二次读取，用两窗口和断连验收 |
| 隐私或错误分组 | 请求白名单和记录最小化，核对正文、许可、临时状态及插件内容不进入保存或复制结果 |
| 无资产场景失去入口 | 管理页并集展示，首页仍按正式资产统计，覆盖刷新和空库 |
| 打开配套丢失选择 | 本次状态独立于详情，键盘和窄屏验证往返、位置和勾选 |

## 4. 兼容性

无外部依赖或数据迁移。只有明确保存才创建对应记录。旧版可以忽略新文件，回退时保留记录，再次升级重新核对。备份资料库时如需保留搭配需另存两份本机记录。临时组合与原有文字核对保持兼容。

## 5. 任务分解

| 清单组 | 文件范围与顺序 | 判定 |
|---|---|---|
| 1 | 新增 web/server 记录模块，修改 main.mjs、library.mjs 和共享的 materials、scenes 定义 | 按库拒绝非法写入，冲突与损坏可恢复 |
| 2 | Reader、关联选择与双向索引、配套样式 | R1–R4 |
| 3 | Scenes、Discovery、Composer、组合管理与入口 | T1–T3 |
| 4 | 本次清单、Navigation、Reader、Plugins、Composer、浏览器入口与 README | T4–T8 |
| 5 | web/tests 服务与浏览器集成，评审与业务验收 | PRD 全量，旧版回归结果有效 |
