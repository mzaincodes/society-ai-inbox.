#!/usr/bin/env bash
# Deploy the whole stack to a fresh Ubuntu 22.04/24.04 server over SSH.
#
#   ./scripts/deploy-server.sh ubuntu@203.0.113.10
#
# Run it again after code changes: it re-syncs and rebuilds. Data is kept.
# Public HTTPS links come from Cloudflare quick tunnels, so the server needs
# no domain and no open ports except SSH.
set -euo pipefail

TARGET="${1:?usage: $0 user@server-ip}"
KEY="${SSH_KEY:-$HOME/.ssh/society_inbox_deploy}"
DIR="society-inbox"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SSH=(ssh -i "$KEY" -o StrictHostKeyChecking=accept-new -o ServerAliveInterval=30 "$TARGET")

cd "$ROOT"

# 1. Server secrets: kept locally in .env.server (git-ignored), reused on every deploy.
if [ ! -f .env.server ]; then
  KEYLINE="$(grep '^GOOGLE_GENERATIVE_AI_API_KEY=' .env 2>/dev/null || grep '^GOOGLE_GENERATIVE_AI_API_KEY=' apps/api/.env)"
  rnd() { openssl rand -hex "$1"; }
  umask 077
  cat > .env.server <<EOF
$KEYLINE
GEMINI_MODELS=gemini-3-flash-preview,gemini-3.5-flash-lite,gemini-3.1-flash-lite
JWT_SECRET=$(rnd 32)
POSTGRES_PASSWORD=$(rnd 16)
ORG_NAME=Society Inbox
MCP_TOKEN=$(rnd 24)
STAFF_PASSWORD=demo-$(rnd 3)
SEED_ON_START=
PUBLIC_CHAT_URL=
BIND_ADDR=127.0.0.1
TZ=Asia/Karachi
EOF
  echo "› created .env.server (staff password, MCP token, DB password)"
fi

# 2. Docker + swap on the server (idempotent).
echo "› preparing server"
"${SSH[@]}" 'bash -s' <<'REMOTE'
set -e
if ! command -v docker >/dev/null || ! docker compose version >/dev/null 2>&1; then
  sudo apt-get update -qq
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq docker.io docker-compose-v2 docker-buildx rsync >/dev/null
  sudo systemctl enable --now docker
fi
command -v rsync >/dev/null || sudo apt-get install -y -qq rsync >/dev/null
sudo usermod -aG docker "$USER" || true
# Next.js builds need ~2 GB; add swap on small VMs.
if [ "$(free -m | awk '/Mem:/{print $2}')" -lt 3500 ] && ! swapon --show | grep -q /swapfile; then
  sudo fallocate -l 4G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile >/dev/null && sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi
mkdir -p ~/society-inbox
REMOTE

# 3. Copy the project (sources only) and the server secrets.
echo "› uploading project"
rsync -az --delete -e "ssh -i $KEY -o StrictHostKeyChecking=accept-new" \
  --exclude node_modules --exclude .next --exclude dist --exclude '*.tsbuildinfo' \
  --exclude .env --exclude .env.server --exclude 'apps/*/.env' --exclude eval/.cache \
  --exclude .DS_Store --exclude .git \
  ./ "$TARGET:$DIR/"
rsync -az -e "ssh -i $KEY" .env.server "$TARGET:$DIR/.env"

# 4. Build one image at a time (small VMs), then start everything with the tunnels.
echo "› building and starting (first run takes a few minutes)"
"${SSH[@]}" "cd $DIR && for s in api web chat; do for try in 1 2 3; do sudo docker compose build \$s && break; [ \$try = 3 ] && exit 1; echo 'retrying build'; sleep 5; done; done && sudo docker compose --profile tunnel up -d"

# 5. Wait for the public links.
echo "› waiting for public links"
for _ in $(seq 1 30); do
  WEB="$("${SSH[@]}" "cd $DIR && sudo docker compose logs tunnel-web 2>/dev/null | grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' | tail -1" || true)"
  CHAT="$("${SSH[@]}" "cd $DIR && sudo docker compose logs tunnel-chat 2>/dev/null | grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' | tail -1" || true)"
  [ -n "$WEB" ] && [ -n "$CHAT" ] && break
  sleep 4
done
echo
echo "  Dashboard : ${WEB:-<not ready yet — run: ssh $TARGET 'cd $DIR && sudo docker compose logs tunnel-web | grep trycloudflare'>}"
echo "  Chatbox   : ${CHAT:-<not ready yet>}"
echo "  Logins    : admin@etihad.demo (and the others on the login page) · password in .env.server (STAFF_PASSWORD)"
