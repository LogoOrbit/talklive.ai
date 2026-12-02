#!/bin/bash
# Gives the GitHub runner SSH access to the server, from two repository secrets:
#   HETZNER_IP       the server's IPv4 address
#   HETZNER_SSH_KEY  the private key, as pasted (multi-line) or base64 on one line
set -euo pipefail
: "${HETZNER_IP:?HETZNER_IP secret is missing}"
: "${HETZNER_SSH_KEY:?HETZNER_SSH_KEY secret is missing}"

mkdir -p ~/.ssh
chmod 700 ~/.ssh
if printf '%s' "$HETZNER_SSH_KEY" | grep -q 'BEGIN'; then
  printf '%s\n' "$HETZNER_SSH_KEY" > ~/.ssh/id_ed25519
else
  printf '%s' "$HETZNER_SSH_KEY" | tr -d ' \r\n' | base64 -d > ~/.ssh/id_ed25519
fi
chmod 600 ~/.ssh/id_ed25519

for i in 1 2 3 4 5; do
  ssh-keyscan -T 10 -H "$HETZNER_IP" >> ~/.ssh/known_hosts 2>/dev/null && break
  sleep 5
done
cat >> ~/.ssh/config <<EOF
Host server
  HostName $HETZNER_IP
  User root
  IdentityFile ~/.ssh/id_ed25519
  ServerAliveInterval 30
EOF
ssh server true
echo "Connected to the server."
