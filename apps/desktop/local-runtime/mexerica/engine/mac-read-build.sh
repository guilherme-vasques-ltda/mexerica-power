#!/bin/sh
# Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
set -eu

if [ "$#" != 2 ] && [ "$#" != 3 ]; then
  printf '%s\n' 'Usage: sh mac-read-build.sh NODE_HEADERS OUTPUT.node [--linux-test|--linux-race-test|--mac-race-test]' >&2
  exit 2
fi

source_dir=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
source=mac-read.cc
case "${3-}" in
  --linux-race-test|--mac-race-test) source=mac-read-race.test.cc ;;
esac
case "$(uname -s):${3-}" in
  Darwin:|Darwin:--mac-race-test) set -- "$1" "$2" -D_DARWIN_C_SOURCE -bundle -undefined dynamic_lookup -framework CoreFoundation ;;
  Linux:--linux-test|Linux:--linux-race-test) set -- "$1" "$2" -shared -fPIC -DMAC_READ_LINUX_TEST ;;
  *) printf '%s\n' 'mac-read is only built for macOS unless Linux tests are explicit' >&2; exit 2 ;;
esac

headers=$1
output=$2
shift 2
"${CXX:-c++}" -std=c++17 -O2 -DNAPI_VERSION=8 -Wall -Wextra -Werror \
  -fvisibility=hidden -I "$headers" "$source_dir/$source" -o "$output" "$@"
