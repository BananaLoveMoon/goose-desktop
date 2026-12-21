#!/usr/bin/env bash
# push.sh - 一键推送 Goose Desktop 到 GitHub
# token 通过环境变量 GITHUB_TOKEN 传入，绝不写入文件。
#
# 用法:
#   GITHUB_TOKEN=github_pat_xxx bash scripts/push.sh
#
# 说明: 使用已验证可用的本地代理 127.0.0.1:10808 转发 github.com。

set -e
cd "$(dirname "$0")/.."

if [ -z "$GITHUB_TOKEN" ]; then
  echo "错误: 请先设置环境变量 GITHUB_TOKEN"
  echo "  GITHUB_TOKEN=github_pat_xxx bash scripts/push.sh"
  exit 1
fi

PROXY="http://127.0.0.1:10808"
REMOTE="https://github.com/BananaLoveMoon/goose-desktop.git"

echo "=== 验证 token 权限 ==="
CODE=$(curl -s --max-time 20 -o /dev/null -w "%{http_code}" \
  -X POST \
  -H "Authorization: Bearer $GITHUB_TOKEN" \
  -H "Accept: application/vnd.github+json" \
  -H "Content-Type: application/json" \
  https://api.github.com/repos/BananaLoveMoon/goose-desktop/git/blobs \
  -d '{"content":"dGVzdA==","encoding":"base64"}')
echo "blob write HTTP $CODE"
if [ "$CODE" != "201" ]; then
  echo "token 无 contents=write 权限，请先在 GitHub 修复或重新生成 token。"
  exit 1
fi

echo "=== 推送 ==="
HTTPS_PROXY="$PROXY" HTTP_PROXY="$PROXY" \
  git push -u "https://x-access-token:${GITHUB_TOKEN}@github.com/BananaLoveMoon/goose-desktop.git" main

echo "=== 完成 ==="
HTTPS_PROXY="$PROXY" HTTP_PROXY="$PROXY" \
  curl -s --max-time 20 \
    -H "Authorization: Bearer $GITHUB_TOKEN" \
    https://api.github.com/repos/BananaLoveMoon/goose-desktop \
    | python -c "import sys,json; d=json.load(sys.stdin); print('仓库:',d.get('html_url')); print('默认分支:',d.get('default_branch')); print('大小:',d.get('size'),'KB')"
