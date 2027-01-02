#!/usr/bin/env bash
# Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
set -euo pipefail

# Installed means it runs: a binary for another OS is on PATH and still fails.
if helm version --short >/dev/null 2>&1; then
  echo "helm already installed: $(helm version --short)"
  exit 0
fi

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
source "$script_dir/../../_runtime/scripts/install-binary.sh"
helm_arch="$(install_arch)"

# Resolve the latest stable release tag from GitHub (no auth required).
latest="$(curl -fsSL https://api.github.com/repos/helm/helm/releases/latest \
  | grep '"tag_name"' | head -1 | sed -E 's/.*"([^"]+)".*/\1/')"

if [ -z "$latest" ]; then
  echo "could not resolve latest helm release" >&2
  exit 1
fi

os="$(uname -s | tr '[:upper:]' '[:lower:]')"
url="https://get.helm.sh/helm-${latest}-${os}-${helm_arch}.tar.gz"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

curl -fsSL "$url" -o "${tmp}/helm.tar.gz"
check_download "${tmp}/helm.tar.gz" "$(curl -fsSL "${url}.sha256sum" | cut -d' ' -f1)"
tar -xzf "${tmp}/helm.tar.gz" -C "$tmp"

bin="${tmp}/${os}-${helm_arch}/helm"
chmod +x "$bin"

install_binary "$bin" helm

helm version --short
