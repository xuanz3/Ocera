#!/bin/zsh
set -eu
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
export WRANGLER_SEND_METRICS=false
if ! command -v node >/dev/null || ! command -v npx >/dev/null; then
  echo 'Install Node.js 24 or later first.'
  exit 1
fi
if [[ ! -f .ocera-secrets.json ]]; then
  echo 'Missing .ocera-secrets.json. For an existing site, restore this file from your backup first.'
  exit 1
fi
node package-downloads.mjs --check
node cloudflare/preflight.mjs
wrangler_cli=(npx --yes wrangler@4.166.0)
if [[ "${1:-}" == "--check" ]]; then
  "${wrangler_cli[@]}" deploy --dry-run --secrets-file .ocera-secrets.json
  exit
fi
echo 'Authorize Cloudflare in your browser, then return to this window.'
"${wrangler_cli[@]}" login
"${wrangler_cli[@]}" whoami
site="$(node -p "JSON.parse(require('fs').readFileSync('wrangler.jsonc','utf8')).name")"
echo "This will deploy Ocera, the account service and public downloads to the Worker named $site and set both secrets from your local configuration."
echo 'If the Worker already exists, confirm that it belongs to this project and uses the original storage key.'
printf 'Check the account and site. Type y to deploy or anything else to cancel.  '
read -r ok
[[ "$ok" == y || "$ok" == Y ]] || exit 0
"${wrangler_cli[@]}" deploy --secrets-file .ocera-secrets.json
echo 'Deployment complete. Open the workers.dev address above to write. Use /download/ for downloads and /readyz to check the account service.'
