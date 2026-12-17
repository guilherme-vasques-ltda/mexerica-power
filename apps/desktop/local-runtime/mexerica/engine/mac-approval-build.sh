#!/bin/sh
# Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
set -eu

if [ "$#" -ne 2 ]; then
  printf '%s\n' 'Usage: sh mac-approval-build.sh NODE_API_HEADERS OUTPUT.node' >&2
  exit 2
fi
if [ "$(/usr/bin/uname -s)" != Darwin ]; then
  printf '%s\n' 'mac-approval must be built with the macOS SDK on macOS' >&2
  exit 1
fi
if [ ! -f "$1/node_api.h" ]; then
  printf '%s\n' 'NODE_API_HEADERS must contain node_api.h' >&2
  exit 2
fi
case $2 in
  *.node) ;;
  *) printf '%s\n' 'OUTPUT must end in .node' >&2; exit 2 ;;
esac

source_dir=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
output_dir=$(CDPATH='' cd -- "$(dirname -- "$2")" && pwd)
output="$output_dir/$(basename -- "$2")"
if [ -d "$output" ]; then
  printf '%s\n' 'OUTPUT must be a file, not a directory' >&2
  exit 2
fi
tmp=$(mktemp -d "$output_dir/.mac-approval.XXXXXXXX")
trap 'rm -rf "$tmp"' 0
trap 'exit 1' HUP INT TERM

/usr/bin/xcrun --sdk macosx clang++ \
  -std=c++17 -mmacosx-version-min=12.0 -arch arm64 -arch x86_64 \
  -bundle -undefined dynamic_lookup -fobjc-arc -fblocks -fvisibility=hidden \
  -Wall -Wextra -Werror -DNAPI_VERSION=8 \
  -framework Foundation -framework Security -framework LocalAuthentication \
  -I "$1" "$source_dir/mac-approval.mm" -o "$tmp/addon.node"
mv -f "$tmp/addon.node" "$output"
