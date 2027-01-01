#!/bin/bash
# Disposable proof, never merged: what the notes proof needs on this machine. The apps come ready.
set -euo pipefail
export CI=1 NUPHOS_NO_UPDATE=1; T0=$(date +%s); s(){ echo "[setup $(( $(date +%s)-T0 ))s] $*"; }
REPO=https://github.com/guilherme-vasques-ltda/mexerica-power
mkdir -p ~/src ~/t; cd ~/src; git init -q .
curl -fsSL -o /tmp/old.zip $REPO/releases/download/desktop-v0.186.1/Mexerica-0.186.1-arm64.zip &
git fetch -q --depth 1 $REPO.git "$GITHUB_SHA"; git checkout -q FETCH_HEAD
s "source $(git rev-parse HEAD)"
npm install --no-audit --no-fund --silent --prefix ~/t bun@1.4.5 pnpm@10.34.9
export PATH="$HOME/t/node_modules/.bin:$PATH"; command -v go >/dev/null || brew install --quiet go >/dev/null
wait; unzip -q -o -j /tmp/old.zip 'Mexerica.app/Contents/Resources/local-runtime/openab' -d ~/t
bun install --frozen-lockfile >/tmp/bun.log 2>&1 || { tail -20 /tmp/bun.log; exit 1; }
(cd apps/backend && bun install --frozen-lockfile >/tmp/bun-backend.log 2>&1) || { tail -20 /tmp/bun-backend.log; exit 1; }
(cd apps/desktop && pnpm install --frozen-lockfile >/tmp/pnpm.log 2>&1) || { tail -20 /tmp/pnpm.log; exit 1; }
s deps
(cd apps/desktop && node local-runtime/prepare.mjs --targets darwin-arm64 --require --openab ~/t/openab >/tmp/prep.log 2>&1) || { tail -30 /tmp/prep.log; exit 1; }
s runtime
curl -fsSL https://fastdl.mongodb.org/osx/mongodb-macos-arm64-8.0.4.tgz | tar -xz -C ~/t
curl -fsSL -o /tmp/rustfs.zip https://github.com/rustfs/rustfs/releases/download/1.0.0/rustfs-macos-aarch64-v1.0.0.zip
mkdir -p ~/t/rustfs && unzip -q -o /tmp/rustfs.zip -d ~/t/rustfs; chmod +x "$(find ~/t/rustfs -type f -name rustfs | head -1)"
cat > ~/env.sh <<EOF
export PATH="$PATH" MONGOD="$(find ~/t -name mongod -type f | head -1)" RUSTFS="$(find ~/t/rustfs -type f -name rustfs | head -1)" OUT="$RUNNER_TEMP/prova-motor"
EOF
touch ~/ready; s ready
