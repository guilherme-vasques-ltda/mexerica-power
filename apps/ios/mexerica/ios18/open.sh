#!/bin/bash
# Opens the app on iOS 18 as mexerica-ios18.yml does, on two Macs:
#   open.sh build <app folder>              with the release's Xcode; leaves app.tar in the folder
#   open.sh open <app folder> <screens>     with an iOS 18 Simulator; leaves a picture per opening
# `build` changes AuthSession.swift in this checkout (hook.py): run it on a checkout to throw away.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
ios=$(cd "$here/../.." && pwd)
mode=$1
mkdir -p "$2"
folder=$(cd "$2" && pwd)
work=$(mktemp -d)

if [ "$mode" = build ]; then
  python3 "$here/hook.py" "$ios/nuphos-ios/Services/AuthSession.swift"
  status=0
  (cd "$ios" && xcodebuild build -project nuphos-ios.xcodeproj -scheme nuphos-ios -configuration Release \
    -destination 'generic/platform=iOS Simulator' -derivedDataPath "$work/dd" \
    ARCHS=arm64 ONLY_ACTIVE_ARCH=NO CODE_SIGN_IDENTITY=- CODE_SIGNING_REQUIRED=NO DEVELOPMENT_TEAM= \
    PROVISIONING_PROFILE_SPECIFIER=) > "$work/build.log" 2>&1 || status=$?
  if [ "$status" != 0 ]; then
    grep -E '(^|[^a-z])error: ' "$work/build.log" | sort -u | head -40 || true
    tail -n 40 "$work/build.log"
    exit "$status"
  fi
  app="$work/dd/Build/Products/Release-iphonesimulator/nuphos-ios.app"
  # The server on this Mac answers over plain HTTP.
  /usr/libexec/PlistBuddy -c 'Delete :NSAppTransportSecurity' "$app/Info.plist" 2> /dev/null || true
  /usr/libexec/PlistBuddy -c 'Add :NSAppTransportSecurity:NSAllowsArbitraryLoads bool true' "$app/Info.plist"
  codesign -f -s - --preserve-metadata=identifier,entitlements "$app"
  tar cf "$folder/app.tar" -C "$(dirname "$app")" nuphos-ios.app
  exit
fi

mkdir -p "$3"
screens=$(cd "$3" && pwd)
bundle=computer.mexerica.appios
tar xf "$folder/app.tar" -C "$work"
consent=$(sed -n 's/.*static let aiConsentVersion = "\(.*\)".*/\1/p' "$ios/nuphos-ios/Services/AccountAPI.swift")
python3 "$here/server.py" "$ios/tests/fixtures/berga-responses.json" "$work/requests" "$consent" &
server=$!
trap 'kill "$server"' EXIT

type=$(xcrun simctl list devicetypes | sed -n 's/^iPhone 16 Pro (\(.*\))$/\1/p')
runtime=$(xcrun simctl list runtimes | sed -n 's/^iOS 18\..* - \(com\.apple\.[^ ]*\).*/\1/p' | tail -1)
echo "$type, $runtime"
phone=$(xcrun simctl create ios18 "$type" "$runtime")
xcrun simctl boot "$phone"
xcrun simctl bootstatus "$phone" -b > /dev/null

running() { xcrun simctl spawn "$phone" launchctl list | awk -v app="$1" 'index($3, app) && $1 ~ /^[0-9]+$/ { found = 1 } END { exit !found }'; }
# Without this, a check that never sees an app would call every opening a crash, or none.
xcrun simctl launch "$phone" com.apple.Preferences > /dev/null
sleep 8
running com.apple.Preferences || { echo "::error::Cannot tell whether an app is open"; exit 1; }
xcrun simctl terminate "$phone" com.apple.Preferences
xcrun simctl install "$phone" "$work/nuphos-ios.app"

failed=0
# opens <name> [signed-in] [chat]: the app must stay open, use at most 700 KB of its 1 MB stack
# and, signed in, ask the server for the account's data.
opens() {
  local name=$1 token=${2:+made-up} chat=${3:-} stack result=ok
  xcrun simctl terminate "$phone" "$bundle" 2> /dev/null || true
  rm -f "$work/stack"
  : > "$work/requests"
  SIMCTL_CHILD_REHEARSAL_STACK="$work/stack" SIMCTL_CHILD_REHEARSAL_TOKEN=$token SIMCTL_CHILD_REHEARSAL_CHAT=$chat \
    xcrun simctl launch "$phone" "$bundle" -apiBaseURL http://127.0.0.1:8899 > /dev/null || result='did not start'
  sleep 20
  running "$bundle" || result='closed by itself'
  stack=$(cat "$work/stack" 2> /dev/null || echo '0 0')
  if [ "$result" = ok ]; then
    if [ "${stack% *}" != 1024 ]; then result='does not have the 1 MB stack of an iPhone'
    elif [ "${stack#* }" -gt 700 ]; then result='uses too much of the stack'
    elif [ -n "$token" ] && ! grep -q signed-in "$work/requests"; then result='did not use the account'; fi
  fi
  xcrun simctl io "$phone" screenshot "$screens/$name.png" > /dev/null 2>&1 || true
  echo "$name: $result (stack of ${stack% *} KB, ${stack#* } KB used, $(wc -l < "$work/requests" | tr -d ' ') requests)"
  [ "$result" = ok ] || { failed=1; echo "::error::iOS 18, $name: $result"; }
}

opens signed-out
opens first-sign-in signed-in
opens again signed-in
xcrun simctl ui "$phone" appearance dark
opens dark signed-in
xcrun simctl ui "$phone" appearance light
for chat in berga-chat chat-release agent-ops; do opens "$chat" signed-in "$chat"; done
find ~/Library/Logs/DiagnosticReports -name 'nuphos-ios*.ips' -exec cp {} "$screens" \; 2> /dev/null || true
exit "$failed"
