# Agent 规则与上下文资产技术方案

[简报](../BRIEF.md) · standard · [技术方案模板](../../_templates/TECH_DESIGN.tmpl.md) · [基线清单](../context/baseline.sha256)

## 需求依据与验收

以 [PRD 第 9 节](../spec/PRD.md) 的 AC-01 至 AC-15 为准，纳入 41 个场景。[原设计](../../../openspec/changes/add-rules-and-context-assets/design.md)中五项决定、来源表、数据边界和回退计划继续适用。下文补充实施时的模块契约、评审重点和异常处理。

## 1. 方案概述

保留本机文件服务、同源 JSON 和浏览器工作台。新增两种普通 Markdown，场景、工具和标签不受分类影响。规则扫描只能读固定文件。导入确认只新增副本。组合复制无需新的持久化对象。

```text
文件选择或只读规则 -> 页面脱敏 -> 一次性导入确认 -> 库内 Markdown
                                                     |
                              剪贴板 <- 复核版本 <- 选材与预览
```

把普通资料与 Skill 发布路径分开可避免引入配置覆盖。组合复用与「交给 Codex 整理」分开，后者仍默认只带所选路径。代价是需要两个独立的临时界面和一次复制前回读。

## 2. 详细设计方案

### 2.1 结构与接口

| 位置 | 职责和不变量 |
| --- | --- |
| [shared](../../../web/shared/) 新增类型和正文约定 | 类型键、模板键、分类、保留名与围栏生成共用。普通笔记仍按路径识别，未知文件不自动迁移 |
| [library](../../../web/server/library.mjs)、[drafts](../../../web/server/drafts.mjs)、[trash](../../../web/server/trash.mjs) | 识别八类，路径检查覆盖新建、另存、恢复。对新类型只移动单文件。草稿支持正规编辑，导入前禁用自动草稿 |
| [reuse](../../../web/server/reuse.mjs) 与 [Markdown](../../../web/shared/markdown.mjs) | 可靠识别独立复用区。正文内部示例按文字保留，链接重定位只修改真实链接 |
| [HTTP](../../../web/server/main.mjs) 与拟新增的 material-import 服务 | 独立的短期计划，通道间不可混用。保留 Host、Origin、4 MiB 和禁缓存约束，错误仅使用相对路径 |
| [工作台](../../../web/src/main.tsx) 与[资产列表](../../../web/src/Discovery.tsx) | 复用 Dialog，提供导入、扫描和组合三个入口，不与删除或 Skill 选择共享状态。复用现有手动复制回退 |

拟议 `/api/material-import/` 路由均为同源 POST。输入严格限定字段。扫描、预览和取消不写文件。每种凭据仅限当前服务，沿用[操作服务](../../../web/server/operations.mjs)十分钟时效，重启失效。

| 后缀 | 请求 | 成功数据与约束 |
| --- | --- | --- |
| scan | 来源标识集合 | 返回本次扫描标识和每项可用性与大小，未选择位置不可读 |
| read | 扫描标识、候选标识 | 仅该项的 UTF-8 正文与不透明版本凭据。记录身份、权限、时间、摘要，不保存原文 |
| preview | 有序材料列表。每项含选中标识、名称、分类、类型、正文，扫描项另有来源凭据 | 推导目标路径和 Markdown。校验所有名称及重名，返回最终副本与确认标识。服务端只保留清单摘要和来源版本 |
| commit | 确认标识及已经核对的同一份材料 | 先消费并复核整批请求，再逐项上锁并验证，分别返回成功、冲突、失败和可用路径 |
| cancel | 对应的预览或扫描标识 | 主动撤销，重复取消无写入。变更范围、关闭或返回时释放持有的确认 |

### 2.2 目录与配置

新增 `templates/rule.md`、`templates/context.md`。首次保存时创建 `rules/分类/名称.md` 或 `contexts/分类/名称.md`，首级目录表示分类，顶层文档为未分类。保留名包含 AGENTS、AGENTS.override、CLAUDE 及 CLAUDE.local 的 Markdown 形式。无新依赖、数据库或工具配置。扫描只允许当前项目根的两份约定文件和显式选择的两份用户规则。测试用启动参数指定虚构 home。

### 2.3 用户交互和数据流

- 手选文件用浏览器读取，校验扩展名、大小、严格 UTF-8 和空白。扫描来源先列出候选，选择后才读正文。两者进入同一核对页，源文字只在当前流程内存，取消后释放。最终预览明确文件路径和保存的全部内容，名称不能包含多行、路径分隔符或控制字符。
- 原文通过足够长的外层围栏封装，正文内的分类、状态和来源示例不参与资产控制。规则和上下文各有专属表单，说明段位于正文之外，原始文字保留换行及缩进。缺失或歧义正文必须单独核对全文，纯空文字不可用。
- 组合按首次选择顺序存储库内路径和版本。当前窗口内可跨类型筛选、上移、下移、移除。进入预览和复制前再次拉取在库版本，变化项显式重新核对，其他项保留。复核期间禁用会更改清单的按钮，网络失败不写剪贴板。

### 2.4 供评审的代码设计

以下为拟议伪代码，展示关键约束，实际验证见测试记录。

```ts
type Material = {
  id: string, type: 'rules' | 'contexts',
  name: string, group: string, body: string, source?: string
}
type Pick = { path: string, revision: string, full: boolean }
```

导入只使用已核对版本。目标由服务端推导，不允许客户端提供任意文件路径。复核整批请求失败时零写入，单项文件状态变化只停止该项。

```js
function commit(token, items) {
  const plan = consumeOnce(token)
  requireEqual(hash(items), plan.digest)
  return reportEach(items, item => withProjectLock(() => {
    const selected = plan.entry(item.id)
    if (selected.source) verifySourceAgain(selected.source)
    const output = renderAndValidate(item)
    requireEqual(output.digest, selected.outputDigest)
    ensureFreeAndSafe(output.path)
    createExclusive(output)
    verifyReadback(output)
    return output.path
  }))
}
```

组合使用同一份已预览的纯文本。对移走再恢复的情况比较入口代次绑定的 revision。重新核对时清除失效项的全文授权。

```js
async function copyPreview(preview) {
  const current = await readLibrary()
  const changed = preview.picks.filter(p => current.get(p.path)?.revision !== p.revision)
  if (changed.length) return requireReview(changed)
  if (!previewStillActive(preview)) return
  return copyOrOfferManualSelection(preview.text)
}
```

## 3. 风险与评审修正

1. 普通保存已持项目写锁，外层再次加锁会产生假冲突。导入调用资料服务内的单次加锁新增入口，锁内校验来源，使用独占新增并回读，不再次调用公开保存方法。
2. 直接用原有复用函数的首个代码块可能截断含嵌套示例的正文。新类型限定唯一顶层复用区，按节点位置和外层围栏精确切片，不裁剪正文。其他类型保持原规则。
3. 只在聚焦时刷新无法保护跨窗口并发。复制前读取服务端最新版本，失败时不复用缓存数据。剪贴板受限时保留可手选的已核对文本。
4. 网络、浏览器内存和外部编辑器没有跨进程事务。版本核对防止使用已检测到的旧材料。禁止记录原文或在入库前暂存，仍需用户自行检查脱敏程度。

## 4. 兼容与回退

不改写现有资产。升级同时更新两端和模板，旧进程停用。回退前确认现有草稿、回收站、目标新文件有可用副本。旧版仅在隔离副本只读核对原六类，保留新类型及本机记录，切回后核对计数和内容。

## 5. 任务分解

沿用[27 项任务](../../../openspec/changes/add-rules-and-context-assets/tasks.md)。第 1、2 组覆盖 AC-01 至 05，第 3、4 组覆盖 AC-06 至 10，第 5 组覆盖 AC-11 至 15。第 6 组联测旧版兼容、跨窗口交互与真实落盘结果。
