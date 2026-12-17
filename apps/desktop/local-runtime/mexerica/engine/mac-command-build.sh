#!/bin/sh
set -eu

if [ "$(uname -s)" != Darwin ] || [ "$#" != 3 ]; then
  printf '%s\n' 'Usage on macOS: sh mac-command-build.sh SUPERVISOR PROBE_SUPERVISOR PROBE' >&2
  exit 2
fi

case "$1:$2:$3" in
  /*:/*:/*) ;;
  *) printf '%s\n' 'Use three absolute output paths in a private build directory' >&2; exit 2 ;;
esac

source_dir=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
git=$(xcrun --find git)
case "$git" in
  /Library/Developer/CommandLineTools/usr/bin/git|/Applications/*.app/Contents/Developer/usr/bin/git) ;;
  *) printf '%s\n' 'The fixed Git must come from CLT or an Xcode bundle in /Applications' >&2; exit 2 ;;
esac

case "$git:$3" in
  *[!a-zA-Z0-9_./:\ -]*) printf '%s\n' 'Unsupported character in executable path' >&2; exit 2 ;;
esac

umask 077
compile() {
  xcrun clang -std=c11 -D_DARWIN_C_SOURCE -O2 -Wall -Wextra -Werror "$@"
}

compile "-DMAC_COMMAND_GIT=\"$git\"" "$source_dir/mac-command.c" -o "$1"
compile "$source_dir/mac-command-probe.c" -o "$3"
compile "-DMAC_COMMAND_GIT=\"$3\"" "$source_dir/mac-command.c" -o "$2"
