#!/bin/bash
set -euo pipefail
[ "${GITHUB_ACTIONS:-}" = true ] || exit 2
[ "${RUNNER_ENVIRONMENT:-}" = github-hosted ] || {
  printf '%s\n' 'This proof requires a disposable GitHub-hosted Mac.' >&2
  exit 2
}
export CI=1 NUPHOS_NO_UPDATE=1 MEXERICA_SKYBERGA_CHROME_PAGES=1 MEXERICA_SKYBERGA_CHROME_WRITE=1
out=$1
mkdir -p "$out" "$RUNNER_TEMP/sky-page-tools"
tool="$RUNNER_TEMP/sky-page-tools"
step=tools
log=
keychain=
previous_default=
previous_list=()
failed() {
  local status=$?
  if [ -n "$keychain" ]; then
    if [ -n "$previous_default" ]; then
      security default-keychain -d user -s "$previous_default" >/dev/null 2>&1 || true
    fi
    if [ -n "${previous_list[0]:-}" ]; then
      security list-keychains -d user -s "${previous_list[@]}" >/dev/null 2>&1 || true
    fi
    security delete-keychain "$keychain" >/dev/null 2>&1 || true
  fi
  if [ "$status" != 0 ] && [ -n "$log" ]; then
    grep -E -i 'error|failed|unresolved|could not|fatal|killed|not found' "$log" |
      cut -c1-260 | tail -20 || true
  fi
  printf '%s exited at %s\n' "$status" "$step"
}
trap failed EXIT
npm install --no-audit --no-fund --silent --prefix "$tool" bun@1.4.5 pnpm@10.34.9
export PATH="$tool/node_modules/.bin:$PATH"
if ! command -v go >/dev/null; then brew install --quiet go; fi
curl --fail --silent --show-error --location \
  https://github.com/guilherme-vasques-ltda/mexerica-power/releases/download/desktop-v0.186.1/Mexerica-0.186.1-arm64.zip \
  --output "$tool/runtime.zip"
unzip -q -j "$tool/runtime.zip" 'Mexerica.app/Contents/Resources/local-runtime/openab' -d "$tool"
step=dependencies
log="$tool/root-build.log"
bun install --frozen-lockfile >"$log" 2>&1
step=auth-fixture-dependencies
log="$tool/auth-fixture-install.log"
mongo_archive="$tool/mongo.tgz"
curl --fail --silent --show-error --location \
  https://fastdl.mongodb.org/osx/mongodb-macos-arm64-8.0.40.tgz --output "$mongo_archive" >"$log" 2>&1
printf '%s  %s\n' fce61aed3543cbd0cf1578130742b2df21d384bc7ceae3a310f2109c716bf015 "$mongo_archive" |
  shasum -a 256 --check >>"$log" 2>&1
mkdir -p "$tool/mongo"
tar -xzf "$mongo_archive" --strip-components=1 -C "$tool/mongo" >>"$log" 2>&1
export MONGOD="$tool/mongo/bin/mongod"
"$MONGOD" --version >>"$log" 2>&1
(cd apps/backend && bun install --frozen-lockfile) >>"$log" 2>&1
bunx playwright-core install chromium --no-shell >>"$log" 2>&1
cd apps/desktop
log="$tool/desktop-deps.log"
pnpm install --frozen-lockfile >"$log" 2>&1
step=runtime
log="$tool/runtime-build.log"
node local-runtime/prepare.mjs --targets darwin-arm64 --require --openab "$tool/openab" >"$log" 2>&1
step=extension
log="$tool/extension-build.log"
pnpm run chrome-extension:build >"$log" 2>&1
step=desktop
log="$tool/desktop-build.log"
pnpm exec vite build >"$log" 2>&1
step=package
log="$tool/desktop-package.log"
pnpm exec electron-builder --mac dir --arm64 --publish never -c.mac.identity=null -c.mac.notarize=false >"$log" 2>&1
app=$(find release -maxdepth 2 -name Mexerica.app -print -quit)
test -d "$app"
step=sign-for-test
log="$tool/ad-hoc.log"
codesign --force --deep --sign - --entitlements build/entitlements.mac.plist "$app" >"$log" 2>&1
installed=/Applications/Mexerica.app
step=install
test ! -e "$installed"
sudo ditto "$app" "$installed"
sudo chown -R "$(id -u):$(id -g)" "$installed"
xattr -dr com.apple.quarantine "$installed" 2>/dev/null || true
test -s "$installed/Contents/Resources/chrome-extension/page-document.js"
step=keychain
log=
previous_default=$(security default-keychain -d user 2>/dev/null | xargs || true)
while IFS= read -r item; do
  item=$(printf '%s' "$item" | xargs)
  if [ -n "$item" ]; then previous_list+=("$item"); fi
done < <(security list-keychains -d user)
password=$(openssl rand -hex 24)
keychain="$tool/proof.keychain-db"
security create-keychain -p "$password" "$keychain"
security unlock-keychain -p "$password" "$keychain"
unset password
if [ -n "${previous_list[0]:-}" ]; then
  security list-keychains -d user -s "$keychain" "${previous_list[@]}"
else
  security list-keychains -d user -s "$keychain"
fi
security default-keychain -d user -s "$keychain"
step=smoke
log=
printf 'version=' >"$out/installed-version.txt"
plutil -extract CFBundleShortVersionString raw "$installed/Contents/Info.plist" >>"$out/installed-version.txt"
disabled=0
node scripts/mexerica/prova-motor/open-installed.mjs "$installed" "$out" disabled 2>&1 |
  tee "$out/installed-disabled.log" || disabled=$?
step=enabled-smoke
enabled=0
node scripts/mexerica/prova-motor/open-installed.mjs "$installed" "$out" enabled 2>&1 |
  tee "$out/installed-enabled.log" || enabled=$?
if [ "$enabled" = 0 ] && [ "$disabled" = 0 ]; then
  step=authenticated-pages
  export E2E_ARTIFACTS="$tool/auth-fixture"
  mkdir -p "$E2E_ARTIFACTS"
  (cd ../.. && node --experimental-strip-types scripts/e2e/installed-chrome-pages.mts "$installed" "$out")
  exit 0
fi
step=control-smoke
mkdir -p "$tool/control"
ditto -x -k "$tool/runtime.zip" "$tool/control"
MEXERICA_SKYBERGA_CHROME_PAGES=0 MEXERICA_SKYBERGA_CHROME_WRITE=0 \
  MEXERICA_SMOKE_IMAGE="$out/control.png" node scripts/mexerica/smoke-cdp.mjs "$tool/control/Mexerica.app" --timeout-ms=90000 2>&1 |
  tee "$out/control-smoke.log" || true
step=installed-smoke
exit 1
