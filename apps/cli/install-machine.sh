#!/bin/sh
# Prepares an empty Linux server for the operator's stock, or reinstalls its
# identity. Run as root from the provider's console, beside install.sh:
#
#   sh install-machine.sh --server URL
#
# install.sh downloads and checks the signed CLI. The service runs as its own
# user with no other rights, only connects out and opens no port. Once a team
# has this computer it joins by itself, and a second service runs the Agents
# as a user of their own, without administrator rights. The one-time
# code is typed at a hidden prompt, never given on the command line.
set -eu
umask 022

HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=/opt/mexerica-machine
STATE=/var/lib/mexerica-machine
NAME=mexerica-machine
UNIT=/etc/systemd/system/$NAME.service
# The team's Agents run as this other user, which cannot read the stock identity in $STATE.
AGENT=mexerica-agent
AGENT_HOME=/home/$AGENT
JOINED=$STATE/runtime/device-credential.json

fail() {
  echo "mexerica machine install: $*" >&2
  exit 1
}

[ "$#" = 2 ] && [ "$1" = --server ] || fail "usage: sh install-machine.sh --server URL"
server=$2
case "$server" in
  *[!A-Za-z0-9.:/_-]*) fail "the server address has characters it cannot carry" ;;
esac
[ "$(uname -s)" = Linux ] || fail "only Linux is supported"
[ "$(uname -m)" = x86_64 ] || fail "only x86_64 is supported"
[ "$(id -u)" = 0 ] || fail "run as root"
command -v systemctl >/dev/null 2>&1 || fail "systemd is required"
# Only an empty server enters the stock: one that already serves a person does not.
for owned in /home/*/.config/mexerica /root/.config/mexerica "$AGENT_HOME/agent" "$JOINED"; do
  [ ! -e "$owned" ] || fail "this computer already has a Mexerica sign-in or agent; use an empty server"
done

NUPHOS_ARCHIVE='' NUPHOS_JOIN_TOKEN='' NUPHOS_INSTALL_DIR="$ROOT/bin" sh "$HERE/install.sh"
# Root owns the program; the service may run it, never change it.
chmod 755 "$ROOT" "$ROOT/bin" "$ROOT/bin/mexerica"

id "$NAME" >/dev/null 2>&1 ||
  useradd --system --user-group --home-dir "$STATE" --no-create-home --shell /usr/sbin/nologin "$NAME"
install -d -m 700 -o "$NAME" -g "$NAME" "$STATE"
id "$AGENT" >/dev/null 2>&1 || useradd --system --user-group --create-home --home-dir "$AGENT_HOME" --shell /bin/bash "$AGENT"
chmod 700 "$AGENT_HOME"
systemctl stop "$NAME.service" >/dev/null 2>&1 || true

code=
if [ -t 0 ]; then
  printf 'One-time code: ' >&2
  stty -echo
  trap 'stty echo' EXIT INT TERM
  IFS= read -r code || true
  stty echo
  trap - EXIT INT TERM
  printf '\n' >&2
else
  IFS= read -r code || true
fi
[ -n "$code" ] || fail "no code given"
printf '%s\n' "$code" |
  runuser -u "$NAME" -- env -i PATH=/usr/bin:/bin HOME="$STATE" MEXERICA_MACHINE_DIR="$STATE" \
    "$ROOT/bin/mexerica" machine enroll --server "$server" ||
  fail "this computer was not enrolled; the service stays stopped"
code=

cat >"$UNIT" <<EOF
[Unit]
Description=Mexerica stock machine health
Wants=network-online.target
After=network-online.target

[Service]
User=$NAME
Group=$NAME
Environment=HOME=$STATE MEXERICA_MACHINE_DIR=$STATE
ExecStart=$ROOT/bin/mexerica machine run
Restart=always
RestartSec=10
RestartPreventExitStatus=78
NoNewPrivileges=yes
CapabilityBoundingSet=
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ReadWritePaths=$STATE

[Install]
WantedBy=multi-user.target
EOF
cat >"/etc/systemd/system/$AGENT.service" <<EOF
[Unit]
Description=Mexerica Agents of the team this computer belongs to
ConditionPathExists=$JOINED
Wants=network-online.target
After=network-online.target

[Service]
User=$AGENT
Group=$AGENT
WorkingDirectory=$AGENT_HOME
Environment=HOME=$AGENT_HOME MEXERICA_AGENT_HOME=$AGENT_HOME/agent MEXERICA_API_URL=${server%/}
# Root only reads the credential: what writes in a folder the Agents control is their own user.
LoadCredential=joined:$JOINED
ExecStartPre=/bin/sh -c 'umask 077 && mkdir -p agent && cp %d/joined agent/device-credential.json'
ExecStart=$ROOT/bin/mexerica agent
Restart=always
RestartSec=10
RestartPreventExitStatus=78
NoNewPrivileges=yes

[Install]
WantedBy=multi-user.target
EOF
cat >"/etc/systemd/system/$AGENT.path" <<EOF
[Unit]
Description=Starts the Agents when this computer joins a team

[Path]
PathChanged=$JOINED

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --quiet "$NAME.service" "$AGENT.service" "$AGENT.path"
systemctl restart "$AGENT.path"
systemctl restart "$NAME.service"
echo "The service $NAME reports this computer. Log: journalctl -u $NAME -f"
