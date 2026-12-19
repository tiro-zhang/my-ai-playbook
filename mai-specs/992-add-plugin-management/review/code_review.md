# 插件管理代码复评

建议合并本次功能。对照 [PRD](../spec/PRD.md)、[设计修订](../design/TECH_DESIGN.md) 和[独立验收记录](../test/TEST_PLAN.md)，未发现未解决的交付阻塞。该结论只覆盖本功能及与已有工作区的集成，不评价其他未提交需求。

## 范围

基线 main `f38e3311d5a78013e218fdab615e61733c9cbe9c` 加开始时已有的 V2 与 V2.1 工作区。检查了暂存区（空）、未暂存改动及未跟踪文件。旧版改动与本功能共享服务入口、同步、类型、菜单、README 和测试入口，按实际调用路径审查，不能仅取 HEAD 差异作为本功能补丁。

受审代码清单按相对路径排序，将各路径的 UTF-8、零字节及文件 SHA-256 原始字节串联后再取 SHA-256。17 份文件合计 `f75cbffa23adbde34f68208cb5f30314d9a6714a3ce2efec1bb203e6e96ddcf2`。

- web/server 下的 main、github-skills、skill-sync、skill-packages、plugin-packages、plugin-library、plugin-install 七份 mjs。
- web/src 下的 Discovery.tsx、FileReview.tsx、main.tsx、model.ts、Plugins.tsx、plugins.css。
- web/tests 下的 plugins.test.mjs、plugin-install.mjs、plugins.mjs 和根目录 package.json。

## 发现与复验

| 优先级 | 触发与影响 | 复核结果 |
|---|---|---|
| P1 | 新增安装路径中，干净的 HOME 缺少 .codex 时 CLI 无法启动。 | [安装模块](../../../web/server/plugin-install.mjs) 第 197 行起，在用户确认后才准备目标目录。真实双端首装、重试跳过、单选隔离通过。 |
| P1 | 自定义根的项目重叠检查按字面比较，会漏掉大小写别名。发现阶段还应跳过嵌套私密目录。 | [来源检查](../../../web/server/plugin-packages.mjs) 第 23–38、199–205 行改用规范化比较并跳过私密子目录。用大小写不同的路径及公私并存的样例回归通过。 |
| P1 | 空扫描保留会话，连续检查错误目录可耗尽 8 个名额。直接从导入进入时按 Esc 曾回到另一个弹窗。 | [扫描](../../../web/server/plugin-library.mjs) 第 136–192 行空结果立即回收。[界面](../../../web/src/Plugins.tsx) 第 217、252、816 行分开关闭与返回。多次空扫描、桌面按键返回和窄屏均已重试。 |
| P2 | 批量提取反复解析全部入口。 | [快照读取](../../../web/server/plugin-library.mjs) 第 44–70 行按目录、文件身份和时间复核后复用最近一包。[同步](../../../web/server/skill-sync.mjs) 第 67 行每次检查只解析一次来源。60 个合成 Skill 单次预览约 1.77 秒降至 0.23 秒，提交约 4.80 秒降至 1.05 秒。替换快照仍会阻止提取。 |

## 证据与边界

- AC-01 至 AC-03、AC-06 通过受限扫描、固定提交、离线读取、版本并存、备注冲突、目录穿越、敏感配置、失效授权与原件保护测试。临时库从 GitHub 真实读取 commit-commands 1.0.1（6 个文件），释放下载目录后可读 README。
- AC-04 通过个人覆写、独立编辑和分发验证。只接受导入方向，复用历史备份与差异授权。插件与个人库的权限保持隔离。
- AC-05 在独立 HOME 运行 `npm run test:plugin-install`。Codex CLI 0.179.0、Claude Code 2.1.331 真实安装记录、版本和文件均一致。部分失败和错误市场清单另用受控替身验证。Cursor 只验手动路径。安装记录不保证登录、授权、Hooks 或 MCP 实际可用。
- AC-07 根目录执行 `npm run test:browser` 全套通过。最后收紧自定义根保护后，复跑 `npm run build`、`npm test`（117/117，含插件 9 项）、`npm run test:plugin-install` 和 `node web/tests/plugins.mjs`，均退出 0。桌面与 390 像素触屏为 Chrome 模拟。正式用户目录没有参与安装。
- 插件与配置内容的敏感信息检测仅覆盖常见形式。快照存放在 Git 忽略的本机目录，包含已登记市场的目录需保留。
