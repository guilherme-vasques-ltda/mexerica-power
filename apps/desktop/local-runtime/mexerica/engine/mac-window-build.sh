#!/bin/sh
set -eu
test "$#" = 2
test "$(uname -s)" = Darwin
test -f "$1/node_api.h"
test ! -e "$2"
test ! -L "$2"
umask 077
tmp=$(mktemp -d "$(dirname "$2")/.mac-window.XXXXXXXX")
trap 'rm -rf "$tmp"' EXIT
/usr/bin/xcrun --sdk macosx clang++ \
  -std=c++17 -mmacosx-version-min=12.0 -arch arm64 -arch x86_64 \
  -bundle -undefined dynamic_lookup -fobjc-arc -fblocks -fvisibility=hidden \
  -Wall -Wextra -Werror -DNAPI_VERSION=8 \
  -framework AppKit -framework ApplicationServices -framework Carbon -framework Security \
  -I "$1" "$(dirname "$0")/mac-window.mm" -o "$tmp/addon.node"
mv "$tmp/addon.node" "$2"
