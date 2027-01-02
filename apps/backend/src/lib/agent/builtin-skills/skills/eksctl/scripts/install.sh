#!/usr/bin/env bash
# Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
set -euo pipefail

# Installed means it runs: a binary for another OS is on PATH and still fails.
if eksctl version >/dev/null 2>&1; then
  echo "eksctl already installed: $(eksctl version)"
  exit 0
fi

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
source "$script_dir/../../_runtime/scripts/install-binary.sh"
eks_arch="$(install_arch)"

release="https://github.com/eksctl-io/eksctl/releases/latest/download"
archive="eksctl_$(uname -s)_${eks_arch}.tar.gz"

tmp="$(mktemp -d)"
curl -fsSL "$release/$archive" -o "$tmp/eksctl.tar.gz"
check_download "$tmp/eksctl.tar.gz" \
  "$(curl -fsSL "$release/eksctl_checksums.txt" | awk -v name="$archive" '$2 == name { print $1 }')"
tar -xzf "$tmp/eksctl.tar.gz" -C "$tmp"

install_binary "$tmp/eksctl" eksctl

rm -rf "$tmp"
eksctl version
