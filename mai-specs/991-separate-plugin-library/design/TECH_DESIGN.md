# 插件库独立页面技术方案

[简报](../BRIEF.md) · standard · [模板](../../_templates/TECH_DESIGN.tmpl.md) · [有效需求与验收 P1–P6](../spec/PRD.md) · 基线 f25feeb 加当前 V2、V2.1 工作区

## 1. 方案概述

采用[已有设计](../../../openspec/changes/separate-plugin-library/design.md)的独立页面与操作面板分工。插件列表、详情放进现有主内容区，侧栏由桌面和窄屏共用。复用插件服务，按需查找、读取，保留原有确认机制。使用现有历史记录可避免维护第二套路由，也避免污染个人资产分类。

## 2. 模块与关键逻辑

| 模块 | 职责与验证重点 |
| --- | --- |
| Discovery、Header、main | 入口切换、主导航高亮、页面挂载。离开插件时显式切回个人范围，场景含「未设场景」 |
| Navigation | 维护当前库内的插件位置。页面地址只含完整快照 ID，查询、焦点和文件留在历史状态中。直达详情没有上一个列表时原地替换 |
| Plugins、plugins.css | 保留独立筛选、分类备注、受限预览。列表与详情读取按库及版本隔离，旧请求不得更新新视图 |
| FileReview、Reader | 复用操作预览及关闭撤销。弹窗覆盖原页面，取消保持阅读位置，不提交、不在历史中保存令牌 |

以下为供评审的 TypeScript 示意，省略展示组件。旧版详情只保存在组件内。进入新详情前将列表选择和滚动写回原历史项，详情仅通过当前库的列表取得版本。

```ts
type PluginPlace = {
  library: string
  id?: string
  query: string
  category: string
  selected?: string
  file?: string
  fromList?: boolean
}

function resolvePage(place: PluginPlace, items: Saved[]) {
  if (place.id === undefined) return { page: 'list' }
  const item = items.find(row => row.id === place.id)
  return item ? { page: 'detail', item } : { page: 'unavailable' }
}
```

列表未就绪时先显示等待或重试，不能用空数组判定快照丢失。选择文件仅更新当前历史项，不将预览正文写入历史。返回时先等列表加载再恢复焦点。操作确认后按用途刷新快照或个人库，刷新失败明确告知，不重发已提交操作。

### 评审修订

1. Navigation 的 snapshot、恢复及地址计算携带同一份插件位置。列表进详情前保存列表项。临时搜索从插件页进入时，退出优先退回原历史项，避免重复详情。无站内列表前项时直接替换为列表。插件页选择场景时显式从空的个人资产条件应用选择。
2. Detail 保持挂载，操作面板作为同级子树，按快照标识隔离。对话框关闭后原触发点仍在。列表加载和文件读取只接受当前库、当前快照、当前请求的结果，卸载清理过期选择。操作返回及异常用真实浏览器核对。

## 3. 风险与 4. 兼容性

- 浏览器离开时操作仍可能在途。未确认预览随面板卸载撤销，已发出的提交以实际结果为准，返回只读核对。
- 私有快照沿用原目录。回退前端后从原管理菜单查看，无数据迁移。用临时库比对前后内容。
- 备注基于原版本提交。冲突保留输入，需重新核对。切换同名快照必须重置写入对象和预览选择。

## 5. 任务分解

以[实施任务](../../../openspec/changes/separate-plugin-library/tasks.md)为唯一进度表。先接入入口和列表，再接入详情与历史，最后对接操作面板。各阶段同步更新 web/tests/plugins.mjs 和 README，最终执行全量构建、服务测试、浏览器回归与规格校验。
