#!/bin/bash
set -euo pipefail
[ "${GITHUB_ACTIONS:-}" = true ] || exit 2
export CI=1 NUPHOS_NO_UPDATE=1 MEXERICA_SKYBERGA_CHROME_PAGES=1
out=$1
mkdir -p "$out" "$RUNNER_TEMP/sky-page-tools"
tool="$RUNNER_TEMP/sky-page-tools"
step=tools
trap 'printf "%s exited at %s\\n" "$?" "$step"' EXIT
npm install --no-audit --no-fund --silent --prefix "$tool" bun@1.4.5 pnpm@10.34.9
export PATH="$tool/node_modules/.bin:$PATH"
if ! command -v go >/dev/null; then brew install --quiet go; fi
curl --fail --silent --show-error --location \
  https://github.com/guilherme-vasques-ltda/mexerica-power/releases/download/desktop-v0.186.1/Mexerica-0.186.1-arm64.zip \
  --output "$tool/runtime.zip"
unzip -q -j "$tool/runtime.zip" 'Mexerica.app/Contents/Resources/local-runtime/openab' -d "$tool"
step=dependencies
bun install --frozen-lockfile >"$tool/root-build.log" 2>&1
cd apps/desktop
pnpm install --frozen-lockfile >"$tool/desktop-deps.log" 2>&1
step=runtime
node local-runtime/prepare.mjs --targets darwin-arm64 --require --openab "$tool/openab" >"$tool/runtime-build.log" 2>&1
step=extension
pnpm run chrome-extension:build >"$tool/extension-build.log" 2>&1
step=desktop
pnpm exec vite build >"$tool/desktop-build.log" 2>&1
step=package
pnpm exec electron-builder --mac dir --arm64 --publish never -c.mac.identity=null -c.mac.notarize=false >"$tool/desktop-package.log" 2>&1
app=$(find release -maxdepth 2 -name Mexerica.app -print -quit)
test -d "$app"
step=sign-for-test
codesign --force --deep --sign - --entitlements build/entitlements.mac.plist "$app" >"$tool/ad-hoc.log" 2>&1
installed=/Applications/Mexerica.app
step=install
test ! -e "$installed"
sudo ditto "$app" "$installed"
test -s "$installed/Contents/Resources/chrome-extension/page-document.js"
step=smoke
node scripts/mexerica/smoke-cdp.mjs "$installed" --timeout-ms=90000 | tee "$out/installed-smoke.log"
printf 'version=' >"$out/installed-version.txt"
plutil -extract CFBundleShortVersionString raw "$installed/Contents/Info.plist" >>"$out/installed-version.txt"
step=passed
