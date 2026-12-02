#!/bin/bash
# One-time preparation of a fresh Ubuntu server. Safe to run again.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive

if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sh
fi
systemctl enable --now docker

apt-get update -qq
apt-get install -y -qq rsync unattended-upgrades >/dev/null

mkdir -p /opt/talklive/app /opt/talklive/data /opt/talklive/fly-backup

# Disk-backed overflow, so a memory peak slows the server instead of killing the app.
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

docker --version
docker compose version
