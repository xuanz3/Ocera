#!/bin/zsh
set -eu
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
export WRANGLER_SEND_METRICS=false
if ! command -v node >/dev/null || ! command -v npx >/dev/null; then
  echo '请先安装 Node.js 24 或更新版本。'
  exit 1
fi
if [[ ! -f .ocera-secrets.json ]]; then
  echo '缺少 .ocera-secrets.json。已有站点请先从你的备份恢复该文件。'
  exit 1
fi
node package-downloads.mjs --check
node cloudflare/preflight.mjs
wrangler_cli=(npx --yes wrangler@4.166.0)
if [[ "${1:-}" == "--check" ]]; then
  "${wrangler_cli[@]}" deploy --dry-run --secrets-file .ocera-secrets.json
  exit
fi
echo '请在浏览器中授权 Cloudflare，授权后回到这里。'
"${wrangler_cli[@]}" login
"${wrangler_cli[@]}" whoami
site="$(node -p "JSON.parse(require('fs').readFileSync('wrangler.jsonc','utf8')).name")"
echo "将把 Ocera 网页、账号服务和公开下载文件部署到 Worker「$site」，并写入本地配置中的两项 Secret。"
echo '如果有同名站点，请确认属于本项目并使用原存储密钥。'
printf '确认账号及站点无误后输入 y 发布，其他输入取消  '
read -r ok
[[ "$ok" == y || "$ok" == Y ]] || exit 0
"${wrangler_cli[@]}" deploy --secrets-file .ocera-secrets.json
echo '部署完成。打开上方的 workers.dev 地址即可写作，在网址末尾加 /download/ 进入下载中心，/readyz 可检查账号服务。'
