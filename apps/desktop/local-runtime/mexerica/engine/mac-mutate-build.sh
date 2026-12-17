#!/bin/sh
set -eu
headers=$1
output=$2
case "$(uname -s):${3-}" in
  Darwin:) set -- -D_DARWIN_C_SOURCE -bundle -undefined dynamic_lookup -framework CoreFoundation ;;
  Darwin:--mac-race-test) set -- -DMAC_MUTATION_RACE -D_DARWIN_C_SOURCE -bundle -undefined dynamic_lookup -framework CoreFoundation ;;
  Linux:--linux-test) set -- -shared -fPIC -DMAC_READ_LINUX_TEST ;;
  Linux:--linux-race-test) set -- -shared -fPIC -DMAC_READ_LINUX_TEST -DMAC_MUTATION_RACE ;;
  *) exit 2 ;;
esac
"${CXX:-c++}" -std=c++17 -O2 -DNAPI_VERSION=8 -Wall -Wextra -Werror -fvisibility=hidden \
  -I "$headers" "$(dirname "$0")/mac-mutate.cc" -o "$output" "$@"
