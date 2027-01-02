#!/usr/bin/env bash
# Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
set -euo pipefail

# Installed means it runs: a binary for another OS is on PATH and still fails.
if kubectl version --client >/dev/null 2>&1; then
  echo "kubectl already installed: $(kubectl version --client --output=yaml 2>/dev/null | grep -E '^\s*gitVersion' | head -1 | awk '{print $2}')"
  exit 0
fi

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
source "$script_dir/../../_runtime/scripts/install-binary.sh"
kube_arch="$(install_arch)"

os="$(uname -s | tr '[:upper:]' '[:lower:]')"
stable="$(curl -fsSL https://dl.k8s.io/release/stable.txt)"
url="https://dl.k8s.io/release/${stable}/bin/${os}/${kube_arch}/kubectl"

tmp="$(mktemp)"
curl -fsSL "$url" -o "$tmp"
check_download "$tmp" "$(curl -fsSL "${url}.sha256")"
chmod +x "$tmp"

install_binary "$tmp" kubectl

kubectl version --client --output=yaml | grep -E '^\s*gitVersion' | head -1
