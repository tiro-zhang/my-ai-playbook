# 998 · 选择同步 Skill 与资产回收站代码评审

[简报](../BRIEF.md) · [验收标准](../spec/PRD.md) · [技术设计](../design/TECH_DESIGN.md) · [独立验收](../test/TEST_PLAN.md)

**复评通过，建议合并。** 2026-12-17 在本机工作区完成评审。初审问题均已修复并复验。未发现未关闭的 P0、P1 或影响本次验收的缺口。本报告不执行提交、合并或发布。

## 范围与证据

仓库尚无 HEAD。`git diff --cached` 和 `git diff` 均为空，`git ls-files --others --exclude-standard` 显示包括原代码在内的工作区文件均未跟踪。用实施前的[基线](../context/baseline.sha256)和本次[评审清单](../context/reviewed.sha256)逐路径对比。基线 41 个文件，修改 16 个，新增 15 个，无删除。评审范围包含 Web 代码、测试、构建配置和依赖锁、使用说明、模板说明及 Git 忽略项。需求产物与 OpenSpec 任务状态另行检查。

- 基线清单 SHA-256 为 `3a5b5e5ff22906696169cb72c8fc19814cea22b697f3f462d5a07f6a62d0678b`。
- 复评清单 SHA-256 为 `19d146639fbe51a859a4a5df9dafbc08e518779a49b6c60e40afc7dfb683ce75`。隔离验收副本逐项核对 56 个文件，包含未变更的调用方。
- 从项目根运行 `shasum -a 256 -c mai-specs/998-add-selective-skill-sync/context/reviewed.sha256` 可复核版本。早期失败证据及独立脚本指纹见[验收记录](../test/TEST_PLAN.md)。

## 初审发现与复评结论

以下均在本次实现和联调中复现，行号对应复评版本。P1 作为阻断项修复后再验，P2 随本次修改复验。

| 级别 | 触发和影响 | 修复位置与复验 |
| --- | --- | --- |
| P1 | 移入后状态表写入中断，同路径重新收录会继承旧收藏并可能接受旧编辑。原路径被新版占用时旧副本还可能无法处理 | [library.mjs](../../../web/server/library.mjs) 第 88、150 行重置复用路径并过滤失效收藏。[trash.mjs](../../../web/server/trash.mjs) 第 44、86、257 行先校验原件完整性，阻止覆盖，只有明确确认才清除指定旧版。[中断回归](../../../web/tests/trash.test.mjs) 第 322 行验证取消、清除及新版逐字节保留 |
| P1 | 只更新资源时，旧编辑基准和新版本相同，旧页可直接保存。整包更换还会重置原创建时间，入口管理注释可能被无谓改写 | [library.mjs](../../../web/server/library.mjs) 第 53、62 行区分整包更新和资产身份。[skill-packages.mjs](../../../web/server/skill-packages.mjs) 第 102 行沿用等价的入口。[回归](../../../web/tests/skill-sync.test.mjs) 第 101 行及 TC-03 验证旧保存被拒、收藏和浏览身份保留 |
| P1 | 收录正文以未闭合围栏或 HTML 注释结束时，追加在文末的状态会被当作示例，导出会携带个人状态 | [markdown.mjs](../../../web/shared/markdown.mjs) 第 130、245、282 行把需要写入的独立状态置于文件头和分类后。[回归](../../../web/tests/skill-sync.test.mjs) 第 166 行核对独立状态、标签、混合换行与导出字节 |
| P1 | 复制中途发生读写失败，保留暂存现场的逻辑把异常统一转成冲突，用户难以判断何时应先处理权限 | [skill-sync.mjs](../../../web/server/skill-sync.mjs) 第 122、203 行保留失败和冲突的区别，错误不泄漏绝对路径。[回归](../../../web/tests/skill-sync.test.mjs) 第 292、313 行及 TC-06 核对失败原因、旧包、单项重试与成功项时间 |
| P2 | 合法多行 YAML 描述扫描正常，入库后列表只显示折叠符号 | [library.mjs](../../../web/server/library.mjs) 第 122 行复用文件头解析，旧异常资料可继续打开修正。[浏览器测试](../../../web/tests/asset-management.mjs) 第 81 行及 TC-03 核对实际描述文字 |

## 契约核对

| 验收条件 | 复核路径 | 结果 |
| --- | --- | --- |
| AC-01 至 05 | [来源限制和比较](../../../web/server/skill-packages.mjs) 第 18、94 行 → [扫描和预览](../../../web/server/skill-sync.mjs) 第 32、89 行 → [多选面板](../../../web/src/SkillSync.tsx) 第 221 行 | TC-01 至 05、14 验证主动扫描、同名多来源、筛选后的已选项、目标切换及手写包导出 |
| AC-06 至 08 | [文件树](../../../web/server/trees.mjs) 第 75 行 → [整包复制](../../../web/server/skill-packages.mjs) 第 155 行 → [差异确认](../../../web/src/SkillDiff.tsx) 第 134 行 | TC-03 至 06 及浏览器回归核对可执行位、管理注释、二进制摘要、类型替换、目标独有内容和默认跳过 |
| AC-09 至 12 | [HTTP 入口](../../../web/server/main.mjs) 第 14 行 → [互斥、一次性计划和结果](../../../web/server/operations.mjs) 第 21、62、93 行 → [发布](../../../web/server/skill-sync.mjs) 第 140 行 | TC-06、10、11、13、14 及故障注入覆盖异源、链接、过期、重复提交、双窗口和回滚受阻 |
| AC-13 至 16 | [预览和移动](../../../web/server/trash.mjs) 第 145、208 行 → [删除和回收站](../../../web/src/TrashDialog.tsx) 第 86 行 → [工作台刷新](../../../web/src/main.tsx) | TC-07 至 10 核对六类边界、引用、共享图片、草稿、收件箱、空库、统计与历史 |
| AC-17 至 20 | [恢复和清除](../../../web/server/trash.mjs) 第 243、257 行 → [独占移动与按清单移除](../../../web/server/trees.mjs) 第 133、164 行 → [结果与重新预览](../../../web/src/FileReview.tsx) 第 113、153 行 | TC-09 至 15 核对同名多版本、恢复不覆盖、残缺记录、仅失败项重试、重启及回退 |

## 运行结果与界面

项目根目录下 `npm run build`、`npm test`、`npm run test:browser` 均退出 0，41 项开发测试与三套浏览器脚本全部通过。独立验收使用新临时用户目录、项目副本和 Chrome，复跑上述三条命令及 `node --test --test-concurrency=1 mai-specs/998-add-selective-skill-sync/test/acceptance.mjs`，15 组通过，无跳过，退出 0。旧版读取对照使用实施前副本。复现时按[测试计划](../test/TEST_PLAN.md)准备隔离目录和旧版路径。

以下截图来自项目浏览器回归的虚构样例，未取用个人资产。

[资产库入口](evidence/desktop-library.png) · [扫描与目录预览](evidence/desktop-scan.png) · [覆盖与移除预览](evidence/desktop-compare.png) · [窄屏回收站](evidence/mobile-trash.png)

## 使用边界

工作台间写锁和清单复核能拦截已检测到的并发变化。其他程序可绕过工作台锁，在检查与文件系统调用之间改动目录。请避免在覆盖、恢复或清除时用其他程序改同一目录。中断后先按[使用说明](../../../README.md)核对现场。测试覆盖本机 Chrome、模拟触屏、临时项目与虚构用户目录。没有用真实 Skill 验证 Codex 加载或执行，也没有在实体手机上测试。
