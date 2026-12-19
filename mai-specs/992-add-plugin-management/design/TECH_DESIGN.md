# 插件扫描、收录与安装技术方案

[返回简报](../BRIEF.md) · 992 · standard · [模板](../../_templates/TECH_DESIGN.tmpl.md) · main f38e331 加工作区 V2.1

## 需求依据与验收

[PRD](../spec/PRD.md) AC-01 到 AC-07 为唯一维护源。隔离试验中 Codex 0.179.0 和 Claude Code 2.1.331 能从临时本地市场安装双清单的纯文本插件并返回版本，Cursor 无本机 CLI。

## 1. 方案概述

插件是一份有来源的只读快照。沿用资产库管理菜单、Reader 的受限正文预览和 FileReview 的核对界面。专用服务在 main.mjs 同源 POST 下挂载，复用 operations、trees、shallow-git 与 skill-sync。目录具备运行配置，使用 Git 忽略的本机空间，现有八类 Markdown 索引保持原样。

## 2. 详细设计

### 2.1 来源与文件

内置根限制为 Codex、Claude Code 插件缓存和 Cursor 插件目录。自定义根限制在用户主目录内，拒绝项目重叠、敏感区、链接和上级路径。按层找四种清单，识别后停止进入后代。GitHub 复用匿名裸库与提交校验，检查路径、完整文件及执行位，在临时目录还原限定范围后走同一核对。临时文件到期或取消清理。

以来源、相对位置、提交和内容摘要确定快照 ID。插件在 .playbook/plugins/&lt;id&gt;/package，旁存 source.json 和独立 notes.json。清单解析出名称、版本、适配格式、MCP 等声明及 Skill 位置。缺显式 Skill 目录时使用 skills。文件清单支持逐路径比较新旧摘要。初版按有界包处理，拒绝特殊条目及疑似凭据，不承诺识别任意敏感内容。

### 2.2 接口与权限

/api/plugins/ 下 scan 仅接受来源参数，返回短期凭据和候选。preview 按凭据与勾选 ID 返回文件及差异，commit 和 cancel 仅收一次性令牌。list、read、notes 通过快照 ID 访问，文件须命中清单，修改备注绑定修订。extract 独立使用 transfers，只允许插件到个人库，在来源函数解析经校验的内部 Skill 根，禁止来源路径透传。同名覆盖复用原有备份与复查规则。

### 2.3 安装与同步

install 预览列出目标、市场、原版冲突、实际操作与风险。每个快照使用独立本地市场名，确认后仅为所选目标生成固定本地来源的市场清单。使用分离参数调用 CLI，设置时间和输出上限，在指定 home 运行并复查安装清单。禁止执行来自插件的命令字符串。Cursor 展示市场安装步骤与版本。外部工具可能产生配置和缓存，失败保留实际状态，避免自动回滚他人的变更。

### 2.4 供评审的代码设计

伪代码只说明授权及校验的关键分支，省略响应排版。

```text
preview(ticket, ids)
  rows = ticket.selectedUnique(ids)
  for row in rows: verifySource(row), compareVersions(row)
  return oneShot(rows)
commit(token)
  for row in consume(token):
    with projectLock:
      if changed(row) then reportConflict
      else if alreadyComplete(row) then skip
      else stageAndVerify(row), publishWithoutReplacement(row)
install(token)
  for tool in consumeInstall(token):
    verifySnapshot()
    if unsupported or same or conflict then reportAndContinue
    else checkTargetAgain(), installSelectedSnapshot(), verifyResult()
```

### 3. 风险评估

同名异源不能直接覆盖，预览标签需标明来源。工具市场、副本或清单变动均可能导致版本错配。用户配置和脚本仅在明确安装授权后由工具处理。失效凭据、伪造目标和来源变更均按拒绝路径验收。

## 4. 兼容性与恢复

无旧数据迁移。回退前保留 .playbook/plugins 及工具仍依赖的本地市场。故障后先看逐项结果及工具清单，重新核对失败目标。插件收录不会把目录登记为 Skill 写入目标。

## 5. 任务分解

| 模块 | 位置与依赖 | 对应验证 |
|---|---|---|
| 扫描与快照 | web/server/plugin*.mjs，复用 Git 和目录保护 | AC-01、02、03、06 |
| 提取与安装 | skill-sync.mjs 与专用安装模块，依赖已核对快照 | AC-04、05、06 |
| UI 与接入 | main.mjs、Discovery、main、model、Plugins 和样式 | AC-01 至 07 |
| 验收与说明 | web/tests、README 和项目测试入口 | AC-07 及完整回归 |

## 评审修订

1. 安装用生成的独立本地市场，清单相对路径固定为 ./package。写入前检查目录及既有清单完全相符，固定市场名绑定快照，工具清单按名、来源和版本核对，同时比较缓存中原文件。逐工具串行，禁止把同步锁跨异步调用后误当作持续占用。异常明确提示市场可能残留。
2. 提取新增只限 import 的专用入口，不能借兼容的传输方法绕过目标限制。重名内部入口禁选。自定义入口逐层验证，令牌不能携带客户端路径。
