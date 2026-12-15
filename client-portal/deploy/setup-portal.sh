#!/usr/bin/env bash
# Sets up the client portal on the server. Run as a sudo user, once:
#   sudo git clone --depth 1 https://github.com/Kalxoznik/portfolio.git /opt/client-portal/src   (first time)
#   sudo bash /opt/client-portal/src/client-portal/deploy/setup-portal.sh
# It does NOT touch Caddy, UX Generator or the static site. It stops on the first problem.
set -euo pipefail

REPO=https://github.com/Kalxoznik/portfolio.git
SRC=/opt/client-portal/src
DATA=/var/lib/client-portal
ENVF=/etc/client-portal.env
PORT=43200

[ "$(id -u)" -eq 0 ] || { echo "Run with sudo."; exit 1; }

echo "== Checks"
command -v node >/dev/null || { echo "Node is not installed."; exit 1; }
node -e 'process.exit(Number(process.versions.node.split(".")[0])>=22?0:1)' \
  || { echo "Node $(node -v) is too old, the portal needs >=22. Nothing was changed."; exit 1; }
NODE_BIN=$(command -v node)
[ "$NODE_BIN" = /usr/bin/node ] || echo "NOTE: node is at $NODE_BIN, edit ExecStart in the unit."
if ss -ltn "sport = :$PORT" | grep -q LISTEN; then echo "Port $PORT is already in use. Stopping."; exit 1; fi
command -v git >/dev/null || { echo "git is not installed."; exit 1; }

echo "== User and folders"
id portal >/dev/null 2>&1 || useradd --system --home-dir /nonexistent --shell /usr/sbin/nologin portal
install -d -m 755 -o root -g root /opt/client-portal
install -d -m 700 -o portal -g portal "$DATA" "$DATA/clients"

echo "== Code (public repo, read-only for the portal user)"
if [ -d "$SRC/.git" ]; then git -C "$SRC" pull --ff-only; else git clone --depth 1 "$REPO" "$SRC"; fi
git -C "$SRC" log --oneline -1
chown -R root:root "$SRC"

echo "== Secret (generated here, never printed)"
if [ ! -f "$ENVF" ]; then
  umask 077
  printf 'PORTAL_SECRET=%s\n' "$(head -c 48 /dev/urandom | base64 -w0)" > "$ENVF"
fi
chown root:root "$ENVF"; chmod 600 "$ENVF"

echo "== Service"
install -m 644 "$SRC/client-portal/deploy/client-portal.service" /etc/systemd/system/client-portal.service
systemctl daemon-reload
systemctl enable --now client-portal
sleep 2
systemctl --no-pager --lines=5 status client-portal || true

echo "== Local check (no clients yet, so expect a login page, HTTP 200)"
curl -s -o /dev/null -w "GET /c/test -> %{http_code}\n" "http://127.0.0.1:$PORT/c/test"
echo "Listening only on loopback:"; ss -ltn "sport = :$PORT"
echo
echo "Done. Next: add the Caddy block from Caddy-block.txt (after backing up the Caddyfile)."
