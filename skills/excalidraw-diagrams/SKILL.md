---
name: excalidraw-diagrams
description: Use when a task involves generating or editing a diagram, chart, illustration, or other visual image, including 流程图、架构图、时序图、关系图、知识结构图、示意图 and 配图, whether standalone or embedded in documents, slides, explanations, or websites.
---

# Excalidraw 绘图

用户的长期偏好：后续涉及图生成，统一使用 `excalidraw` 命令。任务中需要新增或修改图形时自动应用，无需用户重复指定。

## 工具选择

- 使用 shell 中的 `excalidraw` CLI 完成生成和渲染。用户在当前任务明确指定其他工具时，遵循当前指令。
- Mermaid 可以作为输入，但必须通过 `excalidraw mermaid` 生成实际文件；只交付 Mermaid 代码块不算完成绘图。
- 执行前检查 `command -v excalidraw`，按需查看子命令的 `--help`，以本机帮助为准，不猜测参数。
- 默认走本地 `mermaid` / `render`，无需登录。确需云端绘图时，先查看 `excalidraw mcp instructions` 和 `excalidraw mcp tools`；发布、共享图形需有用户授权。
- 命令缺失、执行失败或绘图需求超出能力时，说明具体限制及下一步；不要静默改用其他绘图工具。

## 本地流程

流程、架构、时序等图：编写 Mermaid 输入，用 CLI 转为可编辑 `.excalidraw`，再渲染预览。自由布局图可直接构造 Excalidraw 场景 JSON，再用 `excalidraw render` 渲染。

```sh
excalidraw mermaid diagram.mmd --out diagram.excalidraw
excalidraw render diagram.excalidraw --out diagram.png --scale 2
```

需要矢量图时使用 `--out diagram.svg`。默认保留可编辑源文件和预览，输出到任务约定目录，避免覆盖用户已有文件。

## 验证与交付

确认命令成功、文件存在且非空；打开渲染图检查中文、文字裁切、连线和布局，发现问题后修改源文件并重新渲染。中文字体问题按 `--help` 中的 `--fonts-url` 等选项处理。

交付时展示预览，并链接可编辑源文件；本地文件链接和图片嵌入使用绝对路径。命令未成功时，不声称图片已生成。
