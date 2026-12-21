# 989 代码评审与复验

[需求简报](../BRIEF.md) · [有效验收标准](../spec/PRD.md) · [技术方案](../design/TECH_DESIGN.md) · [独立验收](../test/TEST_PLAN.md) · [实施清单](../../../openspec/changes/upgrade-playbook-v2-3/tasks.md)

## 结论

**建议合并当前集成版本。** 初审发现的切库残留、过期响应、特殊场景与返回焦点均已修复并复验。未发现未关闭的 P0 或 P1。结论针对包含 V2.2 的当前工作区。若后续拆分提交，应对拆分后的实际提交另行验证。

## 评审范围与基线

- 审查 2026-12-20 的本地工作区。HEAD 为 `1b1b1edae8909062786978379b9f98bb628d3be0`，暂存区为空。分别核对 `git diff --cached`、`git diff`、`git ls-files --others --exclude-standard`，涵盖未跟踪的服务、界面、样式和测试。工作区在本期开始前已有未提交的 V2.2。用开工时的副本分离 V2.3 的增量，未撤销前期修改。
- 运行代码、开发测试和使用说明共 24 个文件变化，其中 8 个新增、16 个更新。范围为根目录 README、package.json，web/server 的 library、main、task-library，web/shared 的 materials、scenes 及类型声明，web/src 的 main、Reader、Discovery、Scenes、Navigation、Plugins、Composer、TaskLibrary、Relationships、Combinations、CombinationEditor、tasks.css，以及 web/tests 的 scenes.test、task-library.test、playbook-v2-3。规格与进度另记于 989、ROADMAP 和本期 OpenSpec。
- 指纹取根目录 README.md、package.json 和 `web/{src,server,shared,tests}` 的全部普通文件，按仓库相对路径排序，对「小写 SHA-256、两个空格、路径、换行」组成的清单再取 SHA-256。开工时 120 个文件为 `8463306096d7077da8721467cb43673f5aa34b8f5830337e4ff2cb12ef8b1219`。本次 128 个文件为 `fbddef1958241f6000a67b1a305b6e3490efcbe2033cfe13447908e6561c0508`。只取上述变化的 24 个文件为 `c29193fd878e9a3c6bcf1eec40dc6f166e6a3ec7a28b28bc24d356510b30076c`。
- 另逐个核对独立验收的 97 份构建输入，全部匹配。最终 JS、CSS 摘要前 12 位分别为 `3cf2b576c5f0`、`e44ccc4e07d3`。复制前的原件对照、文件损坏和剪贴板拦截均在隔离资料库进行。

## 关键发现与复评

| 级别及来源 | 触发条件与影响 | 修复位置与验证 |
|---|---|---|
| P1 已关闭 · 本期状态管理 | TC-15 复现查看配套后切库再切回，旧清单及临时勾选重现。另在核对请求延迟时，旧面板卸载后仍有写剪贴板风险 | main.tsx 147–153 换库清理弹层，Navigation.ts 580 清除返回回调，Composer.tsx 151–160 确认面板仍在且库标识一致。TC-15、17 和 isolation 复测残留弹层、旧复制均为零 |
| P1 已关闭 · 本期请求处理 | 评审发现旧列表请求虽不能回写界面，调用方仍可能按其返回值打开旧定义。窗口聚焦也可能改变编辑所依据的版本 | TaskLibrary.tsx 45–94 将过期读取指向当前结果，并发写后重读。CombinationEditor.tsx 289、355–372 固定编辑修订。task-library.mjs 121–133 在写锁内复查。isolation 延迟旧响应后打开新名称，TC-05、11 拒绝旧增删改 |
| P1 已关闭 · 本期请求兼容性 | 启动时以 POST 读取两份列表，原 materials.mjs 第 91 行零 POST 断言失败。保留原测试契约 | server/main.mjs 30–34、86–87 和 TaskLibrary.tsx 50–55 改用同源 GET。快照解析和变更仍需主动操作。原临时组合回归已通过 |
| P1 已关闭 · 既有场景逻辑在本期入口暴露 | TC-07 复现名为「全部场景」的真实场景与筛选同名。最初将仅含组合的场景追加到排序后的目录，也会忽略其顺序 | shared/scenes.mjs 5–8、27–30 区分两个特殊名称，在排序前合并空场景。scenes.test.mjs 57–85 与 TC-07 验证同名选择、无资产场景重排和刷新 |
| P1 已关闭 · 本期多层弹窗 | 桌面键盘回归复现从配套返回再退出，原控件卸载使焦点落在页面主体。长名称也可能挤出行内操作 | main.tsx 244–263、Combinations.tsx 437–442 重新定位触发按钮，失效时回到仍可用的标题。tasks.css 限制弹层内换行和滚动。keyboard、narrow、TC-18 均通过 |
| P2 已关闭 · 本期网络文案 | 在服务完成保存后拦截回包，浏览器只显示英文网络错误，用户不易判断是否应该重试保存 | TaskLibrary.tsx 58–87 提示重读核对，保留明确的服务端错误。lostResponse 和 TC-06、11 验证关联与组合都只写入一次 |

## 按验收标准检查

| 范围 | 审查路径与结果 | 验证入口 |
|---|---|---|
| R1–R4 | Reader.tsx 427、Relationships.tsx 61–76、167–299 使用同一对记录反查。task-library.mjs 25–55、176–199 约束双端身份及唯一性。移走和恢复均不自动换绑。原推荐与组合独立 | TC-01 至 06、19。服务测试 47、79、157、230、262 行 |
| T1–T3 | Discovery.tsx 316、Scenes.tsx 265、TaskLibrary.tsx 106–135 按场景及成员反查。组合的写入、分组、重名和清理由 task-library.mjs 57–94、201–220 校验 | TC-07 至 11。服务测试 136 行，浏览器 lifecycle、concurrency、lostResponse |
| T4–T6 | Combinations.tsx 31–85、306–317 分离保存定义与本次选择。Navigation.ts 299–325、566–580 以内存回调恢复。CombinationEditor.tsx 25–65 和服务端 148–175 复核指定快照，单项失败不阻断其他成员 | TC-12 至 15、19。服务测试 157、189 行，浏览器 faults、isolation |
| T7–T8 | Composer.tsx 151–193 复用两次核对和剪贴板回退，进入预览后不允许隐式更换材料。键盘退出与触屏逐层返回均能继续操作 | TC-16 至 19。浏览器 lifecycle、narrow、keyboard、faults、isolation |

[服务测试](../../../web/tests/task-library.test.mjs) · [场景测试](../../../web/tests/scenes.test.mjs) · [开发浏览器回归](../../../web/tests/playbook-v2-3.mjs) · [原临时组合回归](../../../web/tests/materials.mjs)

## 验证与边界

独立业务验收 19 组全部通过，覆盖 29 个场景。复核完整候选的 23 组浏览器操作、2 组补测和最终错误提示的 5 组定向复验。双窗口连续复用对照了 55 份文件，只有主动编辑的规则变化。开发侧使用不同的样本和断言。

本次使用本机 Chrome、375 像素模拟触屏和测试剪贴板。未测试实体手机、系统剪贴板权限或第三方工具安装。两份本机记录受 Git 忽略，迁移资料库时按[使用说明](../../../README.md#为同一场景保存多套任务组合)另行备份。组合和关联各按整份文件判断冲突，不同条目的并发修改也可能需要重读。

### 最终回归

2026-12-20 在本机以 Node.js 26.13.1 和 Chrome 159.0.8154.112 复跑，结果如下。

| 检查 | 证据与判定 |
|---|---|
| `npm test` | 132 项通过，失败、取消、跳过均为 0 |
| `npm run test:browser` | TypeScript 检查和打包成功，11 个脚本全部执行完毕，退出码 0。覆盖原临时组合、场景分类、个人资产管理、三来源搜索、阅读返回及插件流程。V2.3 的 lifecycle、narrow、concurrency、keyboard、faults、lostResponse、isolation 均通过 |
| 只读启动检查 | 原服务的新列表接口返回 404。保留旧进程，另以本机端口 4323 启动当前版本。取资料库返回的标识读取两份列表均为 200，入口及静态文件与构建产物一致。打开管理场景、任务组合和空编辑器再退出，无 POST、外部请求、页面异常或两份记录的写入 |
| 规格与文档 | `openspec validate upgrade-playbook-v2-3 --strict`、五类 Feature 产物路径、相对链接、变更文件格式及 `git diff --check` 通过。HTML 审阅版在 1280 和 375 像素下的页面宽度均等于视口，导航可定位，3 张流程图与 3 块代码均完成渲染 |
