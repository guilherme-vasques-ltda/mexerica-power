#!/bin/bash
# Proof branch only: takes the App Store screenshots and leaves them in the log, the one file this job keeps.
set -uo pipefail
cd "$(dirname "$0")/../../.."
out=$(mktemp -d)
xcrun simctl list devices available | grep -E "iPhone 17 Pro Max|iPad Pro 13" || true
for name in "iPhone 17 Pro Max" "iPad Pro 13-inch (M5)"; do
  xcrun simctl list devices available | grep -qF "$name (" || xcrun simctl create "$name" "$name"
done
bash apps/ios/mexerica/loja/capturas.sh "$out"
status=$?
tar -C "$out" --exclude build.log -czf "$out.tgz" .
echo "INICIO-CAPTURAS"
base64 -b 120 -i "$out.tgz"
echo "FIM-CAPTURAS"
exit "$status"
