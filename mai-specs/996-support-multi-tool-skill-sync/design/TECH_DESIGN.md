# 跨工具 Skill 管理技术方案

[简报](../BRIEF.md) · standard · [模板](../../_templates/TECH_DESIGN.tmpl.md) · [唯一需求及 AC](../spec/PRD.md)

## 1. 方案概述

保留 [OpenSpec 交互与架构](../../../openspec/changes/support-multi-tool-skill-sync/design.md)。基线 0341ed4 的 SkillSync 用前三个固定值提供来源，skill-sync 只接受单个目标，compare 的行标识不含目标。复用包快照、分类转换、一次性令牌和整包发布，仅增加登记、清单和计划所需信息。

## 2. 详细设计

| 模块 | 责任与契约 | 验收 |
|---|---|---|
| 新增 web/server/skill-tools.mjs | tools 返回显示配置和修订号。toolPreview 按修订预览增改、启停、重新激活、移除，toolCommit 仅消费本通道令牌。登记主目录相对路径，返回脱敏显示位置 | AC-01 至 03 |
| skill-packages.mjs、skill-sync.mjs | 扩展根解析。scan 支持按需返回库内名称、扫描时间、关系。先扫描普通目录，后以链接文本匹配本轮已检查的同名来源，不穿透链接 | AC-04、05 |
| skill-sync.mjs | preview 保留 target，新增与之互斥的 targets。选择由库内包与目标集合组成，逐组合传排除、覆盖及共享确认。diff、commit、cancel 仍绑定令牌 | AC-06 至 08 |
| web/src/SkillSync.tsx、SkillDiff.tsx、新增 SkillTools.tsx、SkillInventory.tsx | 从同源接口读取可用工具，清单与对照视图共享选择，按实际操作显示授权及结果。Discovery、main 提供入口 | AC-09 |

设置只写本机 .playbook/skill-tools.json，记录版本、工具标识、名称、图标、路径、权限和目录身份。激活凭据只在服务内存保存，重新启动后自定义工具须核对才可访问。相同实际根只合并操作，先独立鉴权。已有根以设备与目录身份复核，缺失内置根记录已有父级，批内创建后只接受本批新身份。

### 供评审的代码设计

以下为伪代码。调用端不得给出实际写入路径。对操作集合的每个元素独立执行。

```text
for name, selectedTool in selections:
    require enabled and active and writable
    key = canonicalRoot(selectedTool) + "/" + name
    group[key].add(selectedTool)
for action in group:
    inspect source, target, sharedReaders, pendingRecovery
    if unsafe or incompatible: block this action
    else if identical or excluded: skip
    else if shared and not acknowledged: skip
    else if targetExists and not overwrite: skip
    else: bind create or replace to both snapshots and tool permissions
consume(token)
for approved in plan:
    lock project then target
    verify permissions, root identities, sharing and package versions
    stage, verify again, replace, verify final bytes
    on failure restore unchanged backup or retain evidence
    release locks and report one result
```

## 3. 风险评估与兼容

旧请求保持原默认，禁用工具后旧请求同样拒绝。失效计划重新比较，不借重试重放成功项。保留原资产，回退时先核对未恢复位置，旧版不了解禁用设置。文件系统外部进程不参与锁，不能保证跨目录原子性。无自动升级、自动清除或工具运行验证。

## 4. 任务分解

[唯一实施清单](../../../openspec/changes/support-multi-tool-skill-sync/tasks.md)按登记、扫描、计划、发布、集成顺序组织，逐项包含检查方式。

### 复评补充

分发计划键为来源、包名和实际目标，记录全部选中工具。改覆盖决定时比较旧键集合、权限、快照和已知引用，仅允许对相同范围重新确认。重试传失败组合白名单。跳过与不可写不进入发布。

加载设置时校验格式并比对进程内已核对的配置，变更即撤销相关访问。设置写入与提交共用项目锁。自定义根逐级校验，拒绝重叠、敏感区、链接、中途更换的根。普通请求只收已登记标识。发布前查同名恢复日志，仅排除自己生成的工作区，未知中断材料保留并提示。
