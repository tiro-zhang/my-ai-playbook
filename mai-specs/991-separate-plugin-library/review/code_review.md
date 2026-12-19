# 插件库独立页面代码评审

**复评通过，建议合并。** 两项 P1 已关闭。当前工作区通过构建、117 项服务测试、完整的 `npm run test:browser` 和 13 个独立业务验收场景。末次浏览器回归包含桌面和窄屏插件用例，产物与独立验收的版本一致。

## 初评需修改后复查

比较 f25feeb797cb2dd1086ecbcf23b1e7a412fd5716 上含 V2 和 V2.1 的实施前工作区快照与本次工作区。无暂存改动。评审 [PRD](../spec/PRD.md) P1–P6、页面与历史、服务调用和插件回归。旧版插件服务与现有个人库改动仅作调用关系核对。

- **P1，阻断**。初版 [main.tsx](../../../web/src/main.tsx) 第 585 行在页面外保留导入扫描面板。从插件库切到 Skills，打开「导入 → 扫描插件」并开始扫描，浏览器后退。隔离 Chrome 实测已回到插件库，仍有一个打开的对话框和旧选择。应随浏览器导航退出原扫描，复核未提交预览撤销。
- **P1，阻断**。初版 [Plugins.tsx](../../../web/src/Plugins.tsx) 第 237–242、365–370 行仅在扫描数据已挂载时释放票据。拦住扫描响应，导航离开后放行，实测仅收到 list 与 scan，缺少 release。旧面板已存在此隐患，独立路由让后退更容易触发。应在收到晚到结果后立即释放，验证源目录和快照未被写入。

## 修复与复查

1. 两项 P1 已解除。[main.tsx](../../../web/src/main.tsx) 第 117–120 行在导入扫描期间监听浏览器历史切换。[Plugins.tsx](../../../web/src/Plugins.tsx) 第 237–251、379–382 行分别处理已收到与晚到的票据。复跑相同探针，离开后的请求从 list、scan 变为 list、scan、release，浏览器返回后的打开面板数由 1 变为 0。[取消回归](../../../web/tests/plugins.mjs)的 cancelScans 还验证返回前已有预览时收到撤销响应，临时工具目录未变化，未创建快照。
2. 初次全量回归在工作区 V2 分类测试 `web/tests/v2/skills.mjs` 第 231 行发现直系按钮从 9 个增至 10 个。已在 [Discovery.tsx](../../../web/src/Discovery.tsx) 将扩展入口独立分组。保留原断言，并断言扩展组恰有一个插件入口。单跑 V2 浏览器 18 个场景均通过。
3. [导航](../../../web/src/Navigation.ts) 第 123–136、171–175、219–221、246–265、314 行按完整 ID、库身份和历史层级恢复。[插件详情](../../../web/src/Plugins.tsx) 第 649–691、874–876、1032 行复用快照，保留面板下方文件，切换时中止旧读取。核对两窗口并发标注、旧版慢响应、损坏快照、返回和切库测试，未见未授权写入或按同名回退。
4. [业务验收](../test/TEST_PLAN.md)覆盖 P1–P6。另跑 `npm run test:plugin-install`，在临时 HOME 用纯文字样例验证 codex-cli 0.179.0 和 Claude Code 2.1.331。两端文件及登记一致，重复安装跳过，单目标操作未改变另一端。未验证真实工具授权、插件运行或 Cursor 安装。

## 工作区指纹

比较实施前本机副本与复查版本，列出 SHA-256 前 12 位。以上行号及下表均对应包含 V2、V2.1 的集成工作区。独立提交的验证结果另列在[需求简报](../BRIEF.md)中。

| 文件 | 实施前 | 复查 |
| --- | --- | --- |
| web/src/Discovery.tsx | 84b3bfbc38e9 | 6e4ab5dd5277 |
| web/src/Header.tsx | 7d0905468fe5 | d3cef0ce1acc |
| web/src/Navigation.ts | 42f24f17b5a0 | e1a84d460b24 |
| web/src/Plugins.tsx | 340d41baccbd | ad2d261abfae |
| web/src/main.tsx | d87e882dcf3b | ff35c60c37bf |
| web/src/model.ts | 1fc934f8a7d1 | a752660d70ab |
| web/src/plugins.css | 8efbb523f708 | c68c32540e74 |
| web/tests/plugins.mjs | 87c64ee94fdf | ab547c3f3857 |
| web/tests/v2/skills.mjs | a51f508b7ab6 | 97a8d2ab3879 |
| README.md | a0392f89ad81 | aca57524f82a |
