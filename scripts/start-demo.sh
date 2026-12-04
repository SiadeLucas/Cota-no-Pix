#!/usr/bin/env bash
# Starts the public demo in one container: simulated Pix (4001) and api (4000) on the
# loopback, web app on $PORT. Used by the Dockerfile (Railway or any container host).
set -euo pipefail
cd "$(dirname "$0")/.."

# Public https origin of the web app: passkeys are bound to it and the bank link uses it.
public_url="${WEB_BASE_URL:-}"
if [ -z "$public_url" ] && [ -n "${RAILWAY_PUBLIC_DOMAIN:-}" ]; then
  public_url="https://${RAILWAY_PUBLIC_DOMAIN}"
fi
if [ -z "$public_url" ]; then
  echo "Set WEB_BASE_URL to the public https address of the app." >&2
  exit 1
fi

export WEB_BASE_URL="$public_url"
export PIX_PUBLIC_URL="${PIX_PUBLIC_URL:-$public_url}"
export PIX_PROVIDER_URL="http://127.0.0.1:4001"
export PIX_WEBHOOK_URL="http://127.0.0.1:4000/webhook/pix"
export API_URL="http://127.0.0.1:4000"
export RPC_URL="${RPC_URL:-https://sepolia.base.org}"
# Only the api and the simulated Pix share it, both inside this container.
export PIX_WEBHOOK_SECRET="${PIX_WEBHOOK_SECRET:-$(node -e 'console.log(require("node:crypto").randomBytes(32).toString("hex"))')}"

if [ -z "${ISSUER_PRIVATE_KEY:-}" ]; then
  echo "ISSUER_PRIVATE_KEY is not set: quotes work, but purchases and sales stay off." >&2
fi

# Accounts, orders and sales (mount a persistent volume here).
mkdir -p .data

# Plain node processes (no pnpm or tsx launchers in between) keep the demo under 512 MB of RAM.
web_port="${PORT:-3000}"
(cd apps/pix-sim && PORT=4001 exec node --import tsx src/index.ts) &
(cd apps/api && PORT=4000 exec node --import tsx src/index.ts) &
(cd apps/web && PORT="$web_port" exec node node_modules/next/dist/bin/next start -p "$web_port" -H 0.0.0.0) &

# If any service stops, stop the container so the host restarts all of them.
wait -n
exit 1
