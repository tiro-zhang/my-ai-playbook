# 995: GitHub 开源 Skill 收藏

| 项 | 值 |
|---|---|
| Phase | done |
| Profile | standard |
| 优先级 | P1 |
| 负责人 | 本机 Git 用户 |
| 目标日期 | 待填 |
| 涉及子系统 | web/server,web/src,web/tests |

## 一句话描述

按目录收藏完整源码，离线查阅、同步到工具或收录到个人库

## 背景

加星和扫描只覆盖已有文件，无法从公开仓库选取和保留特定版本

## 关键决策

按标准流程完成设计、复评和隔离验收。唯一有效需求与验收标准见 [PRD](spec/PRD.md)。

## 上下文索引

- [素材索引](context/_INDEX.md)
- [技术方案](design/TECH_DESIGN.md) · [图解](design/TECH_DESIGN.html) · [设计复评](review/design_review.md)
- [验收记录](test/TEST_PLAN.md) · [实施清单](../../openspec/changes/add-open-source-skill-collection/tasks.md)
- [代码复评](review/code_review.md)

## 交付记录

2026-12-18 初版完成开发和复评，80 项自动化测试、6 组浏览器脚本和 9 个隔离业务场景通过。受控响应覆盖下载成功、失败与重试。实际 GitHub 匿名请求两次返回 HTTP 403，配额为零，当时缺少真实成功下载证据，暂留评审阶段。没有向真实工具分发或在个人库写入第三方源码。

用户确认改用匿名 Git 浅克隆后，真实公开仓库多选、单目录收藏、离线读取和隔离分发均通过。83 项自动化测试和 6 组浏览器回归通过，原联网阻塞已解除。
