#!/bin/sh
set -eu

if [ "$#" != 2 ] || [ "$(uname -sm)" != "Linux x86_64" ]; then
  printf '%s\n' 'Usage (Linux x64): sh mutation-native-build.sh NODE_HEADERS OUTPUT.node' >&2
  exit 2
fi

source_dir=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
/usr/bin/gcc-13 -std=c17 -Os -DNAPI_VERSION=8 -Wall -Wextra -Werror -fvisibility=hidden \
  -I "$1" -fPIC -shared -s -Wl,--build-id=none,-z,relro,-z,now,-z,noexecstack \
  "$source_dir/mutation-native.c" -o "$2"
/usr/bin/objcopy --remove-section=.comment "$2"
