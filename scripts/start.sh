#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

if ! command -v node >/dev/null 2>&1; then
  echo "错误：未找到 Node.js，请先安装 Node.js 22 或更高版本。" >&2
  exit 1
fi

if ! command -v npm >/dev/null 2>&1; then
  echo "错误：未找到 npm，请先安装 npm。" >&2
  exit 1
fi

NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if (( NODE_MAJOR < 22 )); then
  echo "错误：当前 Node.js 版本为 $(node --version)，请升级到 22 或更高版本。" >&2
  exit 1
fi

if [[ ! -d node_modules ]]; then
  echo "首次运行，正在安装依赖……"
  npm ci
fi

echo "正在启动 AI Playbook：http://127.0.0.1:${PORT:-4321}"
echo "按 Ctrl+C 停止服务。"
exec npm start
