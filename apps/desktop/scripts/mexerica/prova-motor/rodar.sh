#!/bin/bash
set -euo pipefail
D=$(cd "$(dirname "$0")" && pwd)
OUT=$1
SCRATCH=$(mktemp -d)
export RUNNER_TEMP=${RUNNER_TEMP:-$SCRATCH}
mkdir -p "$RUNNER_TEMP/prova-motor" "$OUT"
bash "$D/montar.sh"
# Keep the installed app, test user's profile, and credentials out of the uploaded artifacts.
rm -f "$RUNNER_TEMP/prova-motor/app.zip"
mkdir -p "$SCRATCH/packed"
ditto -x -k /tmp/main.zip "$SCRATCH/packed"
ditto "$SCRATCH/packed/Mexerica.app" /Applications/Mexerica.app
bash "$D/tcc.sh"
export PATH="$HOME/t/node_modules/.bin:$PATH"
(cd "$HOME/src/apps/backend" && bun install --frozen-lockfile && node --input-type=module -e "await import('mongodb')")
if ! command -v mongod >/dev/null; then
  curl -fsSL https://fastdl.mongodb.org/osx/mongodb-macos-arm64-8.0.32.tgz -o "$SCRATCH/mongo.tgz"
  tar -xzf "$SCRATCH/mongo.tgz" -C "$SCRATCH"
  mongo_bin=$(find "$SCRATCH" -type f -name mongod -print -quit)
  test -x "$mongo_bin"
  export PATH="$(dirname "$mongo_bin"):$PATH"
fi
if ! command -v rustfs >/dev/null; then
  rustbase=https://github.com/rustfs/rustfs/releases/download/1.0.0
  rustzip=rustfs-macos-aarch64-v1.0.0.zip
  mkdir -p "$SCRATCH/rust"
  (
    cd "$SCRATCH/rust"
    curl -fsSL "$rustbase/$rustzip" -o "$rustzip"
    curl -fsSL "$rustbase/SHA256SUMS" | grep -F "$rustzip" > sum.txt
    shasum -a 256 -c sum.txt
    unzip -q "$rustzip"
  )
  rustbin=$(find "$SCRATCH/rust" -type f -name rustfs | head -1)
  test -x "$rustbin"
  export RUSTFS="$rustbin"
fi
mongod --version >/dev/null
dbport=27197
mkdir -p "$SCRATCH/db"
mongod --bind_ip 127.0.0.1 --port "$dbport" --dbpath "$SCRATCH/db" --replSet rs0 --nounixsocket --logpath "$SCRATCH/mongo.log" --fork || {
  echo 'Could not start the disposable database';
  grep -oE '"msg":"[^"]+"' "$SCRATCH/mongo.log" | tail -12 || true;
  exit 1;
}
export E2E_MONGODB_URI="mongodb://127.0.0.1:$dbport/?directConnection=true"
(
  cd "$HOME/src/apps/backend"
  node --input-type=module - "$dbport" <<'JS'
import { MongoClient } from 'mongodb'
const port = Number(process.argv[2])
const client = await MongoClient.connect(`mongodb://127.0.0.1:${port}/?directConnection=true`)
try {
  const admin = client.db('admin')
  await admin.command({ replSetInitiate: { _id: 'rs0', members: [{ _id: 0, host: `localhost:${port}` }] } })
  for (let i = 0; i < 30; i++) {
    if ((await admin.command({ hello: 1 })).isWritablePrimary) break
    if (i === 29) throw new Error('Disposable database never elected itself')
    await new Promise((done) => setTimeout(done, 1000))
  }
  console.log('Disposable database is primary')
} finally { await client.close() }
JS
)
F="$SCRATCH/Fixture.app"
mkdir -p "$F/Contents/MacOS"
/usr/libexec/PlistBuddy -c 'Add CFBundleExecutable string Fixture' -c 'Add CFBundleIdentifier string app.fixture.window-watch' -c 'Add CFBundleName string Fixture' -c 'Add CFBundlePackageType string APPL' "$F/Contents/Info.plist"
swiftc "$D/fixture.swift" -o "$F/Contents/MacOS/Fixture"
codesign --force --sign - "$F"
export E2E_ARTIFACTS="$SCRATCH/logs"
mkdir -p "$E2E_ARTIFACTS"
cp "$D/run.mjs" "$HOME/src/scripts/e2e/watch-proof.mjs"
cp "$D/earth.jpg" "$SCRATCH/fixture.json.jpg"
displays=--one-display
if [[ -f "$D/dual-displays" ]]; then
  xcrun clang -fobjc-arc -framework AppKit -framework CoreGraphics "$D/displays.m" -o "$SCRATCH/displays"
  "$SCRATCH/displays" "$SCRATCH/displays.ready" >"$SCRATCH/displays.log" 2>&1 &
  DISPLAY_PID=$!
  for attempt in {1..60}; do
    if [[ -f "$SCRATCH/displays.ready" ]]; then break; fi
    if ! kill -0 "$DISPLAY_PID" 2>/dev/null; then
      wait "$DISPLAY_PID" || { result=$?; echo "Virtual display fixture exited ($result)"; tail -10 "$SCRATCH/displays.log"; exit "$result"; }
    fi
    sleep 0.5
  done
  [[ -f "$SCRATCH/displays.ready" ]] || { echo "Two screens with a 2x primary were not detected"; exit 1; }
  displays=--dual-displays
fi
cd "$HOME/src"
speech=--no-speech
if [[ -f apps/desktop/local-runtime/skyberga-voice.swift ]]; then speech=--speech; fi
if ! node --experimental-strip-types scripts/e2e/watch-proof.mjs "$OUT" "$SCRATCH/fixture.json" "$F" --drawing-baseline "$speech" "$displays"; then
  grep -oE '"msg":"[^"]+"' "$SCRATCH/mongo.log" | tail -12 || true
  exit 1
fi
