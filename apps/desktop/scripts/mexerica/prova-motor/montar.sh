#!/bin/bash
# Disposable proof, never merged: fetches the app to compare with.
set -euo pipefail
curl -fsSL -o /tmp/benson.part https://github.com/kenveroworks/benson/releases/download/v2.1.0/Benson-v2.1.0-macos-arm64.zip
mv /tmp/benson.part /tmp/benson.zip; echo "[build] ready"
