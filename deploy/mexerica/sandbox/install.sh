#!/bin/sh
# Optional after apps/cli/install-machine.sh. No download, daemon startup or image pull.
set -eu
umask 022
root=/opt/mexerica-machine
here=$(cd "$(dirname "$0")" && pwd)
unit=mexerica-sandbox
agent=mexerica-agent

fail() {
  echo "mexerica sandbox: $*" >&2
  exit 1
}

[ "$(uname -s)" = Linux ] && [ "$(id -u)" = 0 ] || fail "run as root on the stock computer"
[ "$#" -eq 1 ] && [ "${#1}" -eq 71 ] && printf '%s\n' "$1" | grep -Eq '^sha256:[0-9a-f]{64}$' ||
  fail "usage: sh install.sh sha256:IMAGE_ID"
image=$1
[ -x "$root/node/bin/node" ] && id "$agent" >/dev/null 2>&1 || fail "prepare the stock machine first"
[ -x /usr/bin/docker ] && [ -S /var/run/docker.sock ] || fail "Docker is required"
[ "$(stat -Lc '%G' /var/run/docker.sock)" = docker ] || fail "the Docker socket needs the docker group"
if runuser -u "$agent" -- test -w /var/run/docker.sock; then fail "the agent must not have Docker access"; fi
/usr/bin/docker image inspect "$image" >/dev/null || fail "load the approved image locally first"
id "$unit" >/dev/null 2>&1 ||
  useradd --system --user-group --home-dir /nonexistent --no-create-home --shell /usr/sbin/nologin "$unit"
install -d -o root -g root -m 755 "$root/sandbox"
for file in broker.mjs runner.mjs client.mjs service.mjs; do
  install -o root -g root -m 644 "$here/$file" "$root/sandbox/$file"
done
cat >"/etc/systemd/system/$unit.service" <<UNIT
[Unit]
Description=Disposable Mexerica task containers
After=docker.service
Requires=docker.service

[Service]
User=$unit
Group=$agent
SupplementaryGroups=docker
RuntimeDirectory=$unit
RuntimeDirectoryMode=0750
UMask=0007
ExecStart=$root/node/bin/node $root/sandbox/service.mjs $image
ExecStopPost=$root/node/bin/node $root/sandbox/service.mjs clean
Restart=on-failure
RestartSec=5
NoNewPrivileges=yes
CapabilityBoundingSet=
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
RestrictAddressFamilies=AF_UNIX
MemoryMax=256M
TasksMax=96

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --quiet "$unit.service"
systemctl restart "$unit.service"
for attempt in 1 2 3 4 5 6 7 8; do
  if runuser -u "$agent" -- env -i "$root/node/bin/node" "$root/sandbox/client.mjs" probe; then
    printf '\n'
    exit 0
  fi
  sleep 1
done
systemctl disable --now "$unit.service"
fail "the sandbox did not answer"
