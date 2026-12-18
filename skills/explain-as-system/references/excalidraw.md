# 用 Excalidraw 表达解释模型

仅在用户指定 Excalidraw 或正在修改该格式产物时读取。先完成系统分析，再决定布局；工具不会替代对关系的判断。

## 本地命令

先确认本机能力，不假定 CLI 或浏览器已经安装：

```sh
command -v excalidraw
excalidraw --help
excalidraw render --help
```

可以生成原生 `.excalidraw` 场景；关系适合自动布局时，也可通过 `excalidraw mermaid` 将 Mermaid 转成可编辑场景，具体参数以本机帮助为准。

对常见本地 CLI，已有场景可这样导出：

```sh
excalidraw render diagram.excalidraw --out diagram.png --scale 1.5 --fonts-url none
excalidraw render diagram.excalidraw --out diagram.svg --fonts-url none
```

`--fonts-url none` 可避免下载字体；中文显示是否正确仍需视觉检查。若缺字，使用可用的本地 CJK 字体或 CLI 支持的字体配置。若浏览器启动失败，先依据错误区分浏览器路径与执行权限问题，再使用环境允许的执行方式。

## 图形检查

- 使用原生可编辑文本、节点和连线；节点按职责命名，容器按责任边界命名。
- 主路径顺序清楚；修复回路连接到实际改变的输入、步骤或配置。
- 区分请求/响应、自动纠错、人工迭代；使用少量一致的颜色或线型，必要时注明含义。
- 节点和线条能追踪到材料中的机制；概念关联不能画成已实现的执行路径。
- 实际查看 PNG，检查中文、截断、重叠和箭头方向；修订后重新渲染。
- 交付 `.excalidraw` 源文件和预览 PNG；需要放大或嵌入文档时附 SVG。修改现有图时沿用原输出位置。

本地生成和渲染足以完成文件交付。云端场景、公开分享或其他外部写入仅在用户要求时执行。
