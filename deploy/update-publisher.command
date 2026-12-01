#!/bin/bash
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")" && pwd -P)
host=${RATE90_SSH_TARGET:-${1:-}}
if [[ -z "$host" ]]; then read -r -p 'Linux SSH 地址 (user@host): ' host; fi
[[ "$host" =~ ^[A-Za-z0-9_][A-Za-z0-9_.@-]*$ ]] || { echo 'SSH 地址无效'; exit 2; }

opts=(-T -o StrictHostKeyChecking=yes -o ConnectTimeout=15 -o ServerAliveInterval=15)
if [[ -n "${RATE90_SSH_PROXY:-}" ]]; then
  [[ "$RATE90_SSH_PROXY" =~ ^127\.0\.0\.1:[0-9]{1,5}$ ]] || { echo 'SSH 代理地址应为 127.0.0.1:端口'; exit 2; }
  opts+=(-o "ProxyCommand=nc -X 5 -x $RATE90_SSH_PROXY %h %p")
fi

tar -czf - -C "$root" publish-home.py seo_pages.py home-service.sh github-known-hosts |
  ssh "${opts[@]}" "$host" '
    set -e
    umask 077
    stage=$(mktemp -d "$HOME/.rate90-publisher.XXXXXXXX")
    trap '\''rm -rf -- "$stage"'\'' EXIT
    tar -xzf - -C "$stage"
    bash "$stage/home-service.sh" publisher
  '
