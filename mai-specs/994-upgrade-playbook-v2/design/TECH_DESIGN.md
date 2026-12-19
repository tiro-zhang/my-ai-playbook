# 工作台的资产导航、个人包阅读与分类

[简报](../BRIEF.md) · standard · [模板](../../_templates/TECH_DESIGN.tmpl.md) · 有效依据与 AC 见 [PRD](../spec/PRD.md) · 代码基线 f38e331

## 1. 总体方案

复用 [原技术设计](../../../openspec/changes/upgrade-playbook-v2/design.md) 的五项决策和分组表。最小交付保留本机同源服务、Markdown 与既有工具注册表。无数据库、依赖升级、后台扫描或迁移。浏览器分离查找条件、已选资产、包内阅读位置和一次操作的确认范围。服务端依据磁盘重新核对每次写入。

## 2. 详细设计

| 模块 | 原有能力与变化 | 关联 |
|---|---|---|
| main、Discovery、Header、Lookup、Dashboard | App 持有 Scope。单选左栏只覆写类型，筛选器可多选，未设场景与具名互斥。列表保存路径集合，分类、删除面板各取一次快照。菜单和读页恢复焦点。1021 起默认双栏，阅读加详情，721–1020 按需展开分类，720 及以下分层 | N1–N4 |
| 新 Scenes、编辑器与表单 | 从正式路径聚合有效场景，去重忽略大小写。个人顺序优先，其余按数量与名称，候选及顺序按 libraryId 存本地。存储失败降级，动态计数不入偏好 | C1–C3 |
| Navigation、Reader、个人包阅读组件 | 历史位置增加相对文件与版本，公开地址始终为入口。验证链接与锚点成功再移动。按请求序号接受响应。附件禁用 HTML、图片加载与编辑。清单失败保留入口 | S1–S3、N3–N4 |
| trash、library、trees 与本机路由 | POST assets/files 兼容旧 path。带 revision 时核对入口。返回 packageVersion。新增 assets/skill-file 只认有效清单内文件，逐层检查，按 1/8 MiB 限制决定 Markdown、源码或原因。UTF-8 往返校验与空字节检查 | S1–S3 |
| skill-inventory、skill-sync、SkillSync | 沿用 scan、preview、diff、cancel、commit。可选 personal 限定当前个人来源。核对只读已选同名包。详情分发明确选目标，原批量保持空选。更新共享关系及工具范围后原结果失效 | S4–S5 |
| 新 classification、Classification 与 library | POST classification/preview 仅收 items、add、remove。两个增减对象仅允许 scenes、tags 数组。commit、cancel 只收 token。原子写入只依赖入口，保留创建时间。收录成功由发布过程返回 path、revision 供另行核对 | C4–C6 |

### 供评审的代码设计

以下为拟议伪代码，具体路径均相对 web。检查重点是包和附件身份分离、两个阶段不会扩大授权、外部写入可见。

```ts
type Personal = {path: string, revision: string, packageVersion: string}
type EntryRef = Pick<Personal, 'path' | 'revision'>
type Place = {path: string, file?: string, packageVersion?: string, top: number, anchor?: string}
// server/trash.mjs 与 src/Navigation.ts
const pkg = verifyEntryAndSnapshot(input.path, input.revision)
conflict(pkg.version === input.packageVersion)
const file = pkg.entries.find(e => e.path === input.file && e.type === 'file')
check(file, '文件不在当前包的清单中')
if (file.size > 8 * MiB) return infoOnly(file)
const bytes = readChecked(resolveVerifiedAncestors(pkg, file), file)
if (!isUTF8(bytes) || bytes.includes(0)) return infoOnly(file)
return textResult(bytes, file.size <= MiB && markdown(file.path))
```

```ts
// server/skill-sync.mjs 的详情预览、调整与执行
if (personal) {
  check(!collection && direction === 'export' && targets.length > 0)
  for (const row of items) check(row.root === 'library' && assetPath(row.name) === personal.path)
}
if (prior) conflict(samePersonal(prior.personal, personal))
const live = compare(roots, db, item)
if (personal) {
  conflict(live.source.version === personal.packageVersion)
  conflict(db.revisionFor(personal.path, hash(live.source.text)) === personal.revision)
}
// 保留 existing current 对目标位置、共享关系、内容、写入权限和 action 的复核
```

```ts
// server/classification.mjs。plan 只在服务器内保存。每项单独加锁
const plan = tokens.take(input)
return execute(plan.items, item => {
  if (item.status !== 'ready') return item.report
  return locked(root, () => {
    const next = computeFromDisk(item.path, item.revision, plan.add, plan.remove)
    conflict(next.identity === item.identity && next.digest === item.digest)
    const saved = db.saveClassification(next) // 不发布图片、不清理草稿
    try {
      conflict(readEntry(saved.path).revision === saved.revision)
      return {status: 'updated', ...saved}
    } catch { return {status: 'uncertain', warning: '请先核对磁盘内容'} }
  })
})
```

### 评审修正后的不变量

- 预览读取、调整、提交与同步差异读取均核对 personal。同一包可以分多行按目标选择，不同包和跨模式调整必须拒绝。入口 revision 无法识别仅附件改变，单独校验整包版本。限定扫描只更新对应工具下该名称的观察记录，既有同目录别名沿用。
- 分类重用单项保存的内部校验与写入，调用方不能通过 HTTP 传入绕过草稿发布的选项。除入口内容版本外，比较文件设备、inode、修改时间等身份信息，原子替换前再检查。对仅改标签的条目不物化推断场景。预览限制同时覆盖草稿更新与正式保存的 JSON 大小。
- 不按路径静默替换收录版本。继续分类必须另行确认。写入回读异常不提供直接重试。迟到读响应、已过期的确认与已完成项均不能推进下一次操作。

## 3. 风险与验证

整包核对为文件数及字节量的线性开销，接受单包按需读取换取对附件变化的识别。记录大包实测耗时，测试快速切换和只改执行位。列表不做全库快照。外部编辑器不参与项目锁，写前检查与回读缩小冲突窗口，无法保证跨进程事务。测试相同内容替换、回收、两窗口草稿与逐项结果。场景为本机偏好，清除浏览器数据会丢失排序，仍可由文件重建归属。

## 4. 兼容与回退

前后端同时更新。旧请求、省略 personal 的批量分发与开源收藏来源保持原规则。切换版本前取消预览，保留草稿。旧版仍读 playbook:v1，忽略新偏好。已确认的磁盘写入不随版本切换撤销。

## 5. 任务分解

按 [32 项任务](../../../openspec/changes/upgrade-playbook-v2/tasks.md) 跟踪。依次实现只读与分类路由、工具核对与来源限定、场景及布局、阅读导航、分类与收录衔接。分别用 web/tests 的接口与浏览器套件验证，再做短片制作任务、新旧互读和既有全量回归。
