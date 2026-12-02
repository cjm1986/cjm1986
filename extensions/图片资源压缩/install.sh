#!/bin/bash
set -e

cd "$(dirname "$0")"

echo "========================================"
echo " Citrus Image Compression - 安装依赖"
echo "========================================"
echo

if ! command -v npm >/dev/null 2>&1; then
  echo "[错误] 未找到 npm，请先安装 Node.js:"
  echo "  https://nodejs.org/"
  echo
  echo "macOS 也可: brew install node"
  echo "Linux 也可: sudo apt install nodejs npm"
  exit 1
fi

echo "正在安装 sharp ..."
npm install

NODE_PATH="$(command -v node)"
if [ -n "$NODE_PATH" ]; then
  printf '{"nodePath":"%s"}' "$NODE_PATH" > node-path.json
  echo
  echo "已保存 Node 路径: $NODE_PATH"
fi

echo
echo "安装完成。请重启 Cocos Creator 后打开「扩展 - 图片压缩工具」。"
