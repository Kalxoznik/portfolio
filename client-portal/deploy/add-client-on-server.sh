#!/usr/bin/env bash
# Run on the server as a sudo user. Adds client "tut" from a folder holding the deck files
# (TUT beauty hub.html, .cover.jpg, .pdf) and prints the link and the password ONCE.
#   sudo bash add-client-on-server.sh /home/ubuntu/tut-files
set -euo pipefail
FOLDER=$(readlink -f "${1:?folder with the .html, .cover.jpg and .pdf files}")
chmod -R a+rX "$FOLDER"
cd /opt/client-portal/src/client-portal
sudo -u portal env PORTAL_DATA=/var/lib/client-portal PORTAL_BASE_URL=https://maxshakurov.com \
  node scripts/client.mjs add tut "TUT beauty hub" "$FOLDER" \
  --note "Pitch deck v1.0, December 15, 2026" --days 30
