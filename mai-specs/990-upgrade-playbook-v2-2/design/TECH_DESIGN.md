# 统一搜索与插件浏览技术方案

[返回需求简报](../BRIEF.md) · standard · [模板](../../_templates/TECH_DESIGN.tmpl.md) · [审阅版](TECH_DESIGN.html)

## 需求依据与验收

[PRD §9](../spec/PRD.md) 是有效 AC 来源。基线 `1b1b1ed`。[OpenSpec 设计](../../../openspec/changes/upgrade-playbook-v2-2/design.md) 记录交互取舍与兼容关系。以下补充本次实现契约和评审依据。

## 1. 方案概述

同一查询在页面汇合，三种来源各自核验。个人结果继续交给原列表，另外两组共享只读结果组件。插件库直接复用插件组的匹配证据，按需要展示父插件或成员。免建常驻索引，避免重复保存源码或把外部条目混入个人选择。

```text
首页 / 全库 → 个人候选与个人文档 → 个人结果 → 阅读 / 整理
           → 插件快照 ─┐
插件库 ────→ 插件快照 ─┴→ 匹配、折叠 → 插件详情
           → 已保存收藏 → 匹配、折叠 → 收藏详情
```

## 2. 详细设计方案

### 2.1 输入、输出与边界

| 路径 | 对象及约束 |
| --- | --- |
| 原 `/api/assets/skill-document-search` | 只接收个人 Skill 路径与版本，复用字面分词、片段坐标以及版本复核 |
| 新 `POST /api/search/snapshots` | 沿用 main.mjs 本机同源、JSON、禁止缓存。仅允许 libraryId、source（plugins 或 collection）、query（非空，至多 4096 字符、128 词）、可选插件 category 及不透明 cursor。拒绝任意文件、路径或写入令牌 |
| 搜索响应 | items 为匹配版本和条目，含来源、版本、名称、入口、排序分、命中字段和文档，可带 more 继续读位置。issues 报未覆盖范围。next 只续查下一批，不回传绝对目录或清单正文 |
| 原 `plugins/read` 与 `skill-collection/read` | 兼容普通读取，搜索时附加库和版本依据，插件复核摘要与标注，收藏复核提交清单和标注。只允许清单内文件。校验失败返回冲突，仍留在结果可重查 |

### 2.2 读取与并发

- 主线程检查库标识和输入。沿用个人查询的有界工作线程、断连取消及服务关闭处理，队列不接受无限堆积。空词与输入法合成不派发。前端按来源、库、查询、分类和轮次隔离响应。
- 服务只从既有目录枚举，使用 [pluginLibrary.load](../../../web/server/plugin-library.mjs) 和 [skillCollection.local](../../../web/server/skill-collection.mjs) 做整包核验。每页每包一次，按清单取正文，复核文件身份、路径和摘要。按文件数、输出量分批，续页复验目录和当前版本。游标在独立短期池绑定原条件及位置，过期或跨条件拒绝。池中不放正文。更多位置按需取，避免密集命中占满内存。
- 插件成员用入口的完整目录，逐段找最近的已声明成员，冲突或错误成员拦住其后代。有效成员的嵌套样例作为文档。公共 README 为插件正文。无效入口、隐藏或私有内容、脚本、异常链接和包外许可不作命中来源。完整描述从解析后的入口获得，清单摘要仍可截短。
- 每个实际版本先限制分类，再算匹配与排序。按 PRD 的身份折叠，插件视图按快照聚合成员证据，保留每个片段的文件路径，按 Skill 删除父级匹配。个人候选和选择均不拼入外部数据。

### 2.3 页面与返回

[Navigation.ts](../../../web/src/Navigation.ts) 保存来源、视图、查询、分类、展开标识、焦点及滚动。历史仅存必要标识和偏移，绝不存正文与命中片段。标题指向入口，路径指向文件开头。打开前核验具体版本，迟到响应只允许当前轮次消费。复用个人原文定位，外部文件无法可靠映射渲染块时定位源码。直接访问插件详情仍能回列表，临时全库搜索沿用原文件快照。收藏详情单独占一层历史，退出只回上一级。恢复后目标被筛掉则聚焦标题。预览和确认状态局限在已挂载的详情，换版本或离开销毁。

### 2.4 供评审的代码设计

以下为设计伪代码，省略 UI 排版与路由样板。共享规则置于 [keywords.mjs](../../../web/shared/keywords.mjs)，两个来源的读取器仅提供已核验字段。

```js
function rank(words, title, description, other, document) {
  const named = w => title.includes(w)
  const core = w => named(w) || description.includes(w)
  const missing = words.filter(w => !core(w) && !other.some(field => field.includes(w)))
  if (missing.length && !missing.every(w => document?.has(w))) return null
  return { tier: missing.length ? 2 : words.every(core) ? 0 : 1,
           score: words.filter(named).length }
}
```

输入为折叠大小写后的字段，同一调用只给一份文档。先比较 tier，再比较 score、时间和稳定标识。位置用原文 UTF-16 偏移。折叠展示和文件展开均不得改变实际打开目标。

```js
async function open(target, request) {
  const verified = await readVersion(target).catch(() => null)
  if (request !== currentRequest || request.signal.aborted) return
  if (!verified) return showRetry(target.source)
  saveTriggerAndScroll()
  enterDetail(target.id, target.file, target.position)
}
```

只有复核成功才导航。历史恢复重新读取，正在处理的来源出错时其他来源继续。写操作保持原预览凭据的独立寿命。

## 3. 风险评估

| 风险 | 措施及验证 |
| --- | --- |
| 大快照重复读取、频繁输入拖慢交互 | 后台限并发并分批，隔离库记录多包耗时及中断，检查空词、切来源与切库 |
| 同名、旧版或异常目录串包 | 来源键与完整入口标识，核对 P1 反例，验证同名版本、无效成员与文件替换 |
| 迟到请求覆盖结果或重放确认 | 轮次隔离与打开前复核，键盘、触控、浏览器前进后退及取消验证 |

## 4. 兼容性考量

旧服务无新接口时展示重启提示并保留个人搜索。无需依赖、配置或原件迁移。回退时恢复前后端并重启，不回滚用户主动创建的副本。

## 5. 任务分解

[实施任务及进度](../../../openspec/changes/upgrade-playbook-v2-2/tasks.md) 统一维护勾选。各步执行对应服务或浏览器用例。

| 步骤 | 变更位置 | 覆盖 |
| --- | --- | --- |
| 1 | web/shared/keywords.mjs、excerpts.mjs、snapshot-results.mjs，web/server/skill-documents.mjs、document-scan.mjs、snapshot-scan.mjs 和各来源读取器 | U2–U4、U8、B2 |
| 2 | web/server/main.mjs、snapshot-search.mjs、search-queue.mjs，web/src/main.tsx、Discovery.tsx、SnapshotSearch.tsx | U1、U3、U4、U6、U7 |
| 3 | web/src/Plugins.tsx、snapshot-search.css 和共享版本与片段组件 | B1–B3、B5 |
| 4 | web/src/Navigation.ts、SkillCollection.tsx、SnapshotFile.tsx、Reader.tsx、DocumentSearch.tsx，复用 DocumentPosition.tsx | U5、U6、U8、B4、B5 |
| 5 | README.md、web/tests/、package.json | 全部用例与独立集成验收 |
