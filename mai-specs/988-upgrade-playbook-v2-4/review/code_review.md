# 988 代码评审与复验

[简报](../BRIEF.md) · [有效 AC](../spec/PRD.md) · [技术方案](../design/TECH_DESIGN.md) · [业务验收](../test/TEST_PLAN.md)

## 最终结论

**建议合并。** 2026-12-20 在包含 V2.2、V2.3 的工作区完成复审。四项 P1 均已关闭，未发现剩余交付阻塞。该判断适用于下文列出的版本和依赖，单独从 HEAD 抽取部分文件需另行验证。

- `npm test` 退出 0，160 项全部通过，无跳过。`npm run test:browser` 退出 0，构建、12 个浏览器脚本全部通过，包含桌面键盘、375 像素模拟触屏、异常中断及恢复。
- [独立业务验收](../test/TEST_PLAN.md#执行结果)覆盖 17 项 AC、40 个场景和两条连续路径。独立副本 75 项服务测试、9 组 V2.4 浏览器测试、26 项补充探针均通过，与全仓回归有重叠，不合计。另行复查 V2.3 回退、旧版改写和再次启用，文件及关系保留。
- OpenSpec 严格校验、变更格式检查和候选文件逐项比对均通过。已核对本机历史及工具状态路径受 Git 忽略。历史明文会保留曾保存的资料，外部编辑须事先自行留版。未验证真实工具加载、插件安装或手机真机。
- 复核范围包含实现、测试和使用说明。评审只记录结果，未提交、推送或部署。

## 第一轮结论

**修改后重新审查。** 2026-12-20 首轮有三项 P1，均影响本次验收。先修复再核对完整候选。未发现需要另行决定业务范围的分歧。

在仓库根目录按工作区审查。HEAD 为 `1b1b1edae8909062786978379b9f98bb628d3be0`，`git diff --cached` 为空。用 `git diff`、`git ls-files --others --exclude-standard` 检查已跟踪和未跟踪内容，再对照实施前保留的工作区快照。快照已含未提交的 V2.2 和 V2.3，不能把相对 HEAD 的全部差异算作本次新增。初评涉及 42 个代码、测试和使用说明文件，其中新增 22 个。对应文件清单在实施前为 `1424e658425e337c301a0930f3149dbf383ecebc83d7b34031fa91b528460756`，初评为 `db41a20542e65a0a24bc569b77540a993b3c7671254b16e1c2230a9925b2e39f`。

## 初评发现

行号对应上述初评快照。三项均已在临时库复现。

| 问题 | 证据、归因及影响 | 解除阻塞条件 |
|---|---|---|
| P1　V2 整理原文后输入误入可复制正文 | [Editor.tsx](../../../web/src/Editor.tsx) 第 570–574 行，旧版已有。`npm run test:browser` 在 [materials.mjs](../../../web/tests/materials.mjs) 第 236 行退出 1。控制下一帧的 Chrome 探针复现，切至备注后焦点又回到背景正文，模拟键入的备注出现在正文，可能被正式保存并随组合复制 | 在渲染完成时立即定位插入点，不能覆盖稍后主动切换的字段。原断言和确定性延迟用例均须通过 |
| P1　H2 不可读目标和目录图片漏报 | 新增的 [diagnose-assets.mjs](../../../web/server/diagnose-assets.mjs) 第 13–30 行只查文件状态。独立验收让普通图片无读权限，并把第二张图片指向目录，接口只报第三张缺失图片 | 逐段检查后核对访问权限和目标类型，禁止借链接读取库外内容。对普通有效链接、权限失败和目录图片分别复验 |
| P1　S1、S2 分批检查期间副本变化 | 新增的 [sync-status.mjs](../../../web/server/sync-status.mjs) 第 453–468 行在合并前只复核工具根目录。13 个临时包中先核对第一项，等待下一批期间修改该项的工具入口，首次结果仍报一致，立即重查却显示工具端修改。失效观察可能成为两端判断依据 | 提交前核对已读副本及身份，失效项不推进一致记录。重测延迟响应、目标独立性和共享路径 |

## 初评验证范围

- `npm test` 退出 0，157 项通过。开发阶段的版本、同步和体检页面专项测试已实际运行。单独的开发用例不能替代完整浏览器回归或独立验收。
- 对照原事务边界，检查了普通保存、分类、导入、工具及第三方转个人、回收恢复和版本恢复。实际在隔离服务上走过 V2.3 → V2.4 → 重启 → V2.3 改写 → V2.4。原备份、插件与收藏、关联和组合均保留，替换的普通文件可只读比较，未补造回退期间版本。
- 当前未授权提交、推送或发布。验收使用临时工具副本和模拟触屏，不推断第三方工具已实际加载。

## 修订复审

独立验收在初评候选上另发现 **P1　S2、S3 同一目录的工具顺序改变会丢失比较依据**。[sync-status.mjs](../../../web/server/sync-status.mjs) 初版第 253–255 行要求本次首选工具和上次持有完全相同的授权。两个有效工具指向同一目录时，先建立一致，再改动工具端，交换勾选顺序或单查第二个工具，实测结果从应有的「工具端有修改」变成「有差异，方向未知」。该问题来自本次新增的副本合并逻辑。

以下行号以最终版本为准。四项阻塞都已重现、修复和复测。

| 复核项目 | 修改与直接证据 | 复验结果 |
|---|---|---|
| V2 整理原文后的焦点 | [Editor.tsx](../../../web/src/Editor.tsx) 第 164–174、579 行在界面渲染时定位一次。[浏览器回归](../../../web/tests/playbook-v2-4.mjs) 第 507 行延迟下一帧，在此之前把焦点移至备注 | 下一帧后焦点仍在备注，输入未混入正文。原 materials 草稿恢复断言和新增用例均通过 |
| H2 图片访问和类型 | [diagnose-assets.mjs](../../../web/server/diagnose-assets.mjs) 第 13–32 行逐段检查路径，拒绝链接和特殊文件，图片必须是可读普通文件。[服务用例](../../../web/tests/health.test.mjs) 第 325 行核对权限错误、目录图片及正常目录引用 | 独立临时库同时报告无读权限、图片指向目录、目标缺失，合法引用未误报，检查未读取图片字节 |
| S1、S2 读取后变动 | [sync-status.mjs](../../../web/server/sync-status.mjs) 第 103–107、488–525 行发布前复核目录、两端文件和共享关系，第 346–359 行按序号合并。[服务用例](../../../web/tests/sync-status.test.mjs) 第 188、266 行 | 13 包分批检查中途改动后首报「需重新检查」。原无依据时，重查为方向未知。已有甲时，短暂相同的乙不替换甲，随后丙与乙仍报冲突。其他目标独立保留 |
| S2、S3 共享目录 | [sync-status.mjs](../../../web/server/sync-status.mjs) 第 276–289 行核对旧授权、实际位置和资产身份。[SyncStatus.tsx](../../../web/src/SyncStatus.tsx) 第 441–443 行按当前所选工具取权限。[服务用例](../../../web/tests/sync-status.test.mjs) 第 232 行 | 交换顺序和单独复检都能识别工具端改动，撤权后旧依据失效，只读入口不能借用同目录的写权限 |

补查 V5、H4 时，将部分已检查情况下的未知范围细化到具体工具。[影响预览](../../../web/server/asset-usage.mjs)和[同步检查](../../../web/server/health.mjs)分别列出已有记录和未检查目标。[贯通用例](../../../web/tests/health.test.mjs)第 180–181、247 行及隔离复验确认对象清单，观察变化后已有恢复确认失效。

## 对照验收口径

| AC | 主要实现与约束 | 执行证据 |
|---|---|---|
| V1、V2、V3 | [历史索引](../../../web/server/asset-history.mjs)按身份和代次区分原件。[正式写入](../../../web/server/library.mjs)与[整包发布](../../../web/server/publish-package.mjs)在覆盖前保全内容，写后核对。留版、命名与草稿各自独立 | [历史测试](../../../web/tests/history.test.mjs)第 52、82、117、277 行及[第三方来源](../../../web/tests/health.test.mjs)第 264 行，另有八类详情、旧库升级与回退 |
| V4、V5、V6 | [原始内容](../../../web/server/version-content.mjs)、[差异及单次恢复](../../../web/server/history-actions.mjs)和[历史页](../../../web/src/VersionHistory.tsx)共享同一版本范围。原件被替换时仅可在允许的范围比较，不自动继承。中断待核对时不伪造完成记录 | [历史测试](../../../web/tests/history.test.mjs)第 82–405 行覆盖双向比较、恢复再撤回、旧确认、身份隔离、损坏与中断，另有长路径整包预览 |
| S1、S2、S3 | [同步判断](../../../web/server/sync-status.mjs)区分检查、上次有效观察和一致依据。检查仅读所选工具，状态页与个人详情复用同一结果 | [副本测试](../../../web/tests/sync-status.test.mjs)检查方向表、权限、共享、独立位置、局部刷新与迟到结果，另有多工具界面检查 |
| S4、S5 | [传输预览](../../../web/server/skill-sync.mjs)复核授权和共享影响。写入后分别核对，外部来源成功不代表个人包一致 | [副本测试](../../../web/tests/sync-status.test.mjs)第 130–231 行，以及浏览器双目标部分失败、响应丢失与重试 |
| H1、H2、H3 | [正式资产诊断](../../../web/server/diagnose-assets.mjs)与[分组检查](../../../web/server/health.mjs)只读核对。关联、组合使用当前直接引用，损坏快照不改绑 | [健康测试](../../../web/tests/health.test.mjs)第 31、77、188、325 行及跨功能场景，含普通清单跳过的异常条目 |
| H4、H5、H6 | [检查页](../../../web/src/HealthCheck.tsx)在跳转时复核问题，返回后显式复检。[分层窗口](../../../web/src/CarePanels.tsx)按当前库隔离，验证依据绑定实际内容 | [健康测试](../../../web/tests/health.test.mjs)第 112、155、199 行与[浏览器回归](../../../web/tests/playbook-v2-4.mjs)的键盘、375 像素触屏、长路径、逐层返回和切库复验 |

## 比较清单

实施前、初评和两次修订使用同一组 42 个路径。根目录包括 `README.md` 和 `package.json`，其余按以下清单复算。将相对路径排序，对每个文件的原始字节计算 SHA-256，小写十六进制摘要后接两个空格、相对路径及换行，缺失文件以 `-` 代替摘要。将所有行拼接后按 UTF-8 再计算 SHA-256。

- `web/server/`　`asset-history.mjs`、`asset-usage.mjs`、`classification.mjs`、`diagnose-assets.mjs`、`files.mjs`、`health.mjs`、`history-actions.mjs`、`library.mjs`、`local-record.mjs`、`main.mjs`、`publish-package.mjs`、`skill-packages.mjs`、`skill-sync.mjs`、`sync-status.mjs`、`trash.mjs`、`version-content.mjs`
- `web/shared/`　`markdown.d.mts`、`markdown.mjs`、`sync-state.d.mts`、`sync-state.mjs`
- `web/src/`　`Care.ts`、`CareDialog.tsx`、`CarePanels.tsx`、`Discovery.tsx`、`Editor.tsx`、`FileReview.tsx`、`HealthCheck.tsx`、`Reader.tsx`、`SkillDiff.tsx`、`SyncStatus.tsx`、`VersionHistory.tsx`、`care.css`、`main.tsx`、`model.ts`
- `web/tests/`　`health.test.mjs`、`history.test.mjs`、`library.test.mjs`、`material-import.test.mjs`、`playbook-v2-4.mjs`、`sync-status.test.mjs`

首轮修订摘要为 `b1eb05dbda67cbadccce676406bcd7bf6f4eec0611b50c926d6c75a50b7f936e`。补充未检查工具范围后为 `58a1413d334569d20bc95f1c7f52910440667ee6e6acd9403e70cebd41a98b49`。最终前端构建 JS 摘要前 12 位为 `a9043ad70df0`，CSS 为 `35bfc3e26591`，与独立验收副本一致。
