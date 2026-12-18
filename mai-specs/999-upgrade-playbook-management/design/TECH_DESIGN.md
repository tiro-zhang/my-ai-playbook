# 共用 Markdown 的个人 AI 实践库

[返回简报](../BRIEF.md) · standard · [设计模板](../../_templates/TECH_DESIGN.tmpl.md) · [V1.0 工作区基线](../context/baseline.sha256)

## 需求依据与验收

[PRD](../spec/PRD.md) 登记 48 项 AC。沿用 [OpenSpec 设计](../../../openspec/changes/upgrade-playbook-management/design.md) 的页面、交换格式、接口和回退方案，以下为实施细化。

## 1. 方案概述

同一篇实践经本地 HTTP 服务供 Web 读写，Codex 在用户确认后直接操作共享文件。浏览器只准备请求。分类、回链和历史位置以相对路径定位，不引入第二份正文。导航与阅读用路径关联最新列表，草稿单独保存冻结基准。

## 2. 详细设计与评审骨架

以下为设计伪代码，省略 UI 和 I/O 样板。实施结论见[代码复评](../review/code_review.md)和[验收记录](../test/TEST_PLAN.md)。

### 文件语义与检索

新增 web/shared/markdown.mjs，供 library.mjs 和前端 model.ts 共用。使用 mdast-util-from-markdown 识别顶层标题、状态、来源、代码和位置，避免正则误改示例。保留原始字符串及偏移，异常元数据只读并提示，可手工修正。遍历成本随文件和输入长度增长，按文件版本复用结果。

```text
read(path, raw)
  isolate leading YAML, inspect first reserved comment
  reject duplicate declaration or unsupported shape for structured edits
  fields = explicit arrays (including []) or per-field directory defaults
  status = actual comment or template row or pending
  sources = standalone source links intersect existing inbox paths
patch = replace only managed spans, last offset first
find = scope + any within facet + every facet + every literal word
rank = descending title hits, descending updated, ascending path
```

### 草稿、图片和正式写入

新增 server/drafts.mjs 沿用文件服务目录及版本校验，主服务仅接受本机同源，所有客户端标识严格限制格式。草稿载荷含编辑模式、目标、来源、元数据、正文和原文件摘要。每个窗口新建独立标识，恢复时沿用原标识和草稿版本。图片另传，正文临时引用只允许本草稿所属图片。用 sharp 限制像素并实际解码，弥补扩展名和文件头无法验证内容的缺陷，代价是本地二进制依赖。

```text
persist(id?, previousDraftRevision, fields)
  missing id -> server assigns random id
  existing id -> require present and matching draft revision
  replace atomically, return new revision
save(path, base, content, draft?)
  reject invalid paths, invalid Skill names, empty bodies
  require target hash == base or exclusive creation
  validate draft revision before image promotion
  for each referenced draft image: publish exclusively, reuse identical retry
  resolve final relative URLs and recheck target immediately before replacement
  on conflict: return 409 and keep draft
  on success: remove only this draft and return new hash
```

### 页面状态与协作

main.tsx 持有最新快照、条件和历史栈。Dashboard 保持原统计及列表模式。Reader 使用现有预览组件，标题锚点按出现顺序区分，链接先检查目标再压栈。编辑时仅响应最新保存结果，手工合并须明确采用新基准。请求对话框仅写剪贴板。加载序号淘汰早到晚回的响应，刷新失败保留旧数据并提示。

## 3. 风险与复评

- 文件替换与附件发布不是跨文件事务。发布失败不写残缺正文，允许暂存图按相同标识重试。文件系统之外的写进程存在最后校验与替换间的竞争窗口。
- 测试草稿旧响应、并发标签页、跨草稿引用、外部移走和回链失效。共享设备注意草稿为本地明文。
- 仅保存版本哈希不足以恢复编辑输入。冲突保留完整草稿和磁盘版，明确选新基准后再保存。

## 4. 兼容性

保留现有 API 和模板回链，忽略目录不入库。V1.0 可读新正文，无法恢复新版草稿。退版前先恢复未保存内容，再切换应用，禁止重排资产。

## 5. 依赖及任务

[原任务](../../../openspec/changes/upgrade-playbook-management/tasks.md) 统一跟踪。先在 shared 和 server 实现 M，再由 Dashboard、main、Reader 提供 D 与 R。Editor 及 drafts 实现 E，新增附件请求和版本测试。最后接入 C，验证外部操作后回读，按第七组做跨模块回归。

### 复评修订

编辑器串行化同一草稿的暂存，正式保存和放弃先停止定时器、等待队列，按钮防重。服务端禁止客户端指定新标识，更新已撤销标识必须失败。异步解码后复查草稿存活，再同步落盘。发布后的清理异常返回成功和独立提示，保留恢复入口。草稿目录和附件路径按逐级检查限定在本库。
