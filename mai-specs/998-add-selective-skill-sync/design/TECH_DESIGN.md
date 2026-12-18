# 选择同步 Skill 与资产回收站

[返回简报](../BRIEF.md) · standard · [技术方案模板](../../_templates/TECH_DESIGN.tmpl.md) · [代码基线](../context/baseline.sha256)

## 需求依据与验收

以 [PRD 中的 AC-01 至 AC-20](../spec/PRD.md) 为准。[原交互与技术设计](../../../openspec/changes/add-selective-skill-sync/design.md)中的 8 项决策和[实施任务](../../../openspec/changes/add-selective-skill-sync/tasks.md)继续适用。以下补充实际模块契约、兼容处理及评审重点。

## 1. 方案概述

本机服务管理磁盘位置，浏览器负责选择与核对。保留 [library](../../../web/server/library.mjs) 的七个资料区和每个 Skill 一篇的索引方式。仅在主动扫描、展开所选包、准备变更及提交时解析资源。收录和导出共用同一比较过程，删除操作只面向项目内正式资产。

| 决策 | 依据及代价 |
| --- | --- |
| 只读清单与写入计划分开 | 比较原始摘要和预期结果，各端多一次读取，能发现仅资源变化。大文件分块计算，文本差异按需查看 |
| 使用 YAML 解析器读取文件头 | 正常处理引号、多行描述和扩展字段。增加一个服务端依赖，避免自行实现语法。无自定义标签、限制别名，不重排原文 |
| 复用原 Markdown 节点位置 | 仅识别顶层管理信息，保留正文、示例、原验证行和换行。拒绝歧义声明 |
| 目标互斥与同盘暂存 | 先验证临时完整包，再切换目录。复制工作量与实际包大小相关，外部程序仍可在检查间隙修改文件 |
| 本机回收站每次一条记录 | 重启后可找回，允许同名多个版本。需额外空间，Git 只跟踪正式文件的变化 |

## 2. 详细设计方案

### 2.1 请求和数据

沿用 [HTTP 入口](../../../web/server/main.mjs) 的 Host、Origin、请求大小及禁缓存规则。所有新操作都采用同源 JSON POST。只接受受限标识和已校验的相对路径。根固定为 `codex`、`agents`、`project` 和 `library`。前两者位于本机用户目录，测试时仅由启动参数注入虚构用户目录。`project` 是可选的只读开发目录。计划及回收站信息不含本机绝对路径。

| /api/ 下的路由 | 输入 | 响应和授权 |
| --- | --- | --- |
| `skill-sync/scan` | 来源标识集合或库内导出模式与目标 | 候选、来源错误、文件清单与差异状态。只读 |
| `skill-sync/preview` | 方向、目标、所选的来源与包名、逐项目标覆盖决定 | 文件差异、预期动作、短期随机确认标识 |
| `skill-sync/diff` | 确认标识、项号、清单内相对路径 | 仅返回已核对的文本或二进制元信息 |
| `assets/preview` | 移入的正式资产路径，或恢复、彻底删除的记录标识 | 各项范围、关联影响、可执行状态、独立确认标识 |
| `assets/trash` | 空对象 | 记录列表、阶段、原路径、删除时间和原件清单 |
| 各自的 `commit` 与 `cancel` | 仅本次确认标识 | 先消费再执行，取消或重放无写入。跨类型请求被拒绝。批内失败逐项返回 |

选择更新撤销原凭据。服务端内存计划绑定动作、版本、原清单摘要、预期目标、失效时间，重启失效。前端只保存展示数据。提交改变目标、附带任意路径、越权请求及缺失确认均拒绝。前端对来源不可读、扫描为空、同名多来源、等待覆盖、跳过、冲突与待核对分别反馈。

### 2.2 目录边界和持久化

- 从可信根逐级检查组件，拒绝链接、硬链接、特殊文件、根重叠及同一目标上的规范化冲突。只认一级合法包，完整保留隐藏资源及嵌套样例。以相对路径、类型、字节摘要与可执行位决定内容差异。原始清单另含文件身份，保护并发替换。临时目录不参与索引。
- `.playbook/generations.json` 按入口路径保存移入和恢复序号，按 Skill 目录保存整包覆盖序号。两者默认从零开始。最近浏览和 SOP 进度只比对入口序号。整包覆盖沿用创建时间和收藏，更新脚本时也会使旧编辑基准失效。
- `.playbook/trash/<id>/` 中的清单记录标题、原相对路径、原件清单、时间、收藏和状态。原件使用独立位置。移入只移动正式资产，恢复禁止覆盖。彻底删除只清除这条记录已核对的剩余内容。中断后不完整版本标为待核对，清理必须重新确认。
- 同步的临时备份与回收站分离。若旧目标被第三方占用，保留旧备份并标明核对位置。异常重启只展示待处理信息。列表与正文复用 [Dialog](../../../web/src/Reader.tsx)，收录、导出及删除的勾选各自独立，返回上一步时保留本次选择。

### 2.3 供评审的代码设计

以下为拟议伪代码。省略展示字段、序列化及错误翻译。评审关注同名占用、旧确认重放、原件可恢复性及批次中部分成功的处理。

```ts
type Entry = { path: string, type: 'file' | 'dir', size: number, hash: string, exec: number }
type Choice = { root: 'codex' | 'agents' | 'project' | 'library', name: string, overwrite: boolean }
type Move = 'trash' | 'restore' | 'purge'
type Plan = { action: Move | 'import' | 'export', generation: number,
              source: string, target: string | null, expected: string, expires: number }
```

```js
function commit(token, channel) {
  const batch = takeOnce(token, channel) // 拒绝过期凭据和其他动作
  return batch.map(item => attempt(item, () => withLocks(item, () => {
    const live = inspectAgain(item)
    if (!matchesOriginal(item, live)) return conflict(item)
    if (item.skip) return skipped(item)
    if (item.transfer) return publishChecked(item, live)
    if (item.action === 'trash') return moveToNewRecord(item, live)
    if (item.action === 'restore') return restoreIfFree(item, live)
    return clearVerifiedRecord(item, live) // 仅接受回收站标识
  })))
}
```

```js
function publishChecked(item, live) {
  const staged = copyToPrivateStage(item)
  verify(staged, item.expected)
  requireUnchanged(live)
  const backup = live.target && moveAside(live.target)
  try {
    publishWithoutClobber(staged, item.target)
    verify(item.target, item.expected)
  } catch (err) {
    recoverIfOwnedOrKeepBackup(item, backup)
    throw err
  }
  finishRecordAndRefresh(item, backup)
}
```

### 2.4 防覆盖与中断边界

1. `withLocks` 按项目串行化单项提交及普通保存、收藏，在外部目标根另取互斥权。写入范围小，采用比单个路径更粗的锁，避免两条路径同时更新共享表。争用返回可重试冲突，扫描与预览不加写锁。
2. 两个序号均为零时，原 revision 仍是正文摘要。非零时绑定各自的序号和摘要。保存需先在锁内比对完整 revision，再将刚读出的字节摘要交给 `atomic` 做最后复核。收件箱不参与删除，保持原校验。
3. 新增目录和恢复目录时，在已检查的父目录内独占创建空目标，记下文件系统身份。再次确认它仍是相同的空目录后，整体移入已验证的目录。失败只撤销仍属本次且为空的占位。普通文件独占链接到空闲目标后解除原位置的链接。外部程序不遵守工作台锁，仍有系统调用之间的极短竞争窗口，不能承诺跨进程事务。
4. 彻底删除按已确认的原始清单由深至浅处理。正常版本少件或清单被篡改时阻止操作。中断版本仅允许逐一核对匹配的剩余条目，遇未知项停止。不得直接递归清空整个回收站或正式目录。只有原件清除后才允许移除这份记录。
5. 移入或恢复中断后，如原路径已有另一版本，只有回收站原件与原清单完全一致时才提供独立的旧版清除确认。原件已回到正式路径时，须核对后完成恢复，不开放清除。

## 3. 风险与验证

| 风险 | 控制和验证 |
| --- | --- |
| 来源与目标只差标签，导出可能泄漏个人分类 | 原始与可传输内容分开比较，字节测试覆盖管理注释、代码围栏、换行和旧条目 |
| 预览后编辑、移走再恢复或相互覆盖 | 复核原始清单与序号，两个服务实例和两个浏览器窗口交错提交 |
| 清除中断、批量部分失败 | 状态先持久化，注入失败后核对原件、备份、收藏、统计和仅失败项重试 |
| UI 中断或过期 | 取消无写入，重启后旧计划失效，旧编辑输入可保存为草稿或另存 |

## 4. 兼容性与回退

旧资料无须迁移。发布时前后端一起更新。先处理未完成任务并恢复旧版需访问的文件，回退后保留本机数据、脚本和完整包。旧版按入口读取，无法操作新版回收站。旧进程应停用，避免绕过新版版本检查。只在隔离旧版副本演练。

## 5. 任务分解

| 原任务 | 文件及前置关系 | 验收 |
| --- | --- | --- |
| 1–3 | 新增服务端文件树、一次性预览、互斥和同步模块，修改 main、library、shared/markdown、依赖清单与说明 | AC-01 至 12 |
| 4–5 | 新增同步面板和样式，修改 Discovery、Reader、main、设置及使用说明，补 web/tests | AC-01 至 12 |
| 6 | 共用服务边界，新增回收站处理，补文件及 HTTP 测试 | AC-13 至 20 |
| 7–8 | 新增删除与回收站 UI，接入 Dashboard、Discovery、Reader、main、Reuse 和历史，补浏览器与回退验证 | AC-09、10、13 至 20 |
