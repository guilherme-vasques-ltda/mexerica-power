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

# Node.js and OpenCode are here before the computer is offered, so a team can talk to an Agent as
# soon as it joins. Both versions are fixed here and change only by a reviewed commit; the Node.js
# checksum is the one in that release's SHASUMS256.txt.
NODE_VERSION=24.24.0
NODE_SHA256=dde10a3a9dc4b3a942ecd0aef322dd9ed3ad869eebe7988cfba8101efd6ea937
OPENCODE_VERSION=2.7.0
if [ ! -x "$ROOT/node/bin/node" ]; then
  work=$(mktemp -d)
  curl -fsS --proto '=https' -o "$work/node.tar.gz" \
    "https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-linux-x64.tar.gz" ||
    fail "could not download Node.js"
  echo "$NODE_SHA256  $work/node.tar.gz" | sha256sum --quiet -c - ||
    fail "the Node.js download does not match its checksum"
  mkdir -p "$ROOT/node"
  tar -xzf "$work/node.tar.gz" -C "$ROOT/node" --strip-components=1 --no-same-owner
  rm -rf "$work"
fi
# The Agents run what is here and never change it: root keeps OpenCode and the runtime.
TOOLS=$ROOT/opencode/bin:$ROOT/node/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
(cd "$AGENT_HOME" && runuser -u "$AGENT" -- env -i HOME="$AGENT_HOME" PATH="$TOOLS" \
  npm install --global --silent --prefix "$AGENT_HOME/opencode" "@opencode/cli@$OPENCODE_VERSION" </dev/null) ||
  fail "could not install OpenCode"
rm -rf "$ROOT/opencode"
mv "$AGENT_HOME/opencode" "$ROOT/opencode"
chown -hR root:root "$ROOT/opencode"
chmod -R u=rwX,go=rX "$ROOT/opencode"
rm -rf "$ROOT/runtime"
RUNTIME=$(env -i HOME=/root PATH=/usr/bin:/bin "$ROOT/bin/mexerica" machine runtime "$ROOT/runtime") ||
  fail "could not install the runtime"
chown -hR root:root "$ROOT/runtime"
chmod -R u=rwX,go=rX "$ROOT/runtime"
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
Environment=HOME=$AGENT_HOME PATH=$TOOLS
Environment=MEXERICA_AGENT_HOME=$AGENT_HOME/agent MEXERICA_API_URL=${server%/}
Environment=NUPHOS_LOCAL_RUNTIME_DIR=$RUNTIME
# OpenCode asks the conversation before each command, and its approval mode answers.
Environment=MEXERICA_OPENCODE_SHELL=ask
# Root leaves the credential in a folder made for this start, and the Agents' own user takes it from
# there. The program reads it once and deletes it before any Agent runs.
Environment=MEXERICA_CREDENTIAL_EACH_START=1
RuntimeDirectory=$AGENT
RuntimeDirectoryMode=0700
ExecStartPre=+/usr/bin/install -o $AGENT -g $AGENT -m 600 $JOINED /run/$AGENT/joined
ExecStartPre=/bin/sh -c 'umask 077 && mkdir -p agent && mv -f /run/$AGENT/joined agent/device-credential.json'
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
