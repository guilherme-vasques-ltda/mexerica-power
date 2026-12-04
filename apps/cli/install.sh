#!/bin/sh
# Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
# Installs or updates the `mexerica` CLI from a release:
#
#   sh install.sh
#
# and joins this machine as one of your computers with a one-time token:
#
#   sh install.sh --join TOKEN [--api-url URL]
#
# No release of this CLI is published yet, so nothing is downloaded by default:
# NUPHOS_DOWNLOAD_URL must point at a mirror of the release assets.
# NUPHOS_VERSION=X.Y.Z pins a version, NUPHOS_INSTALL_DIR changes where it
# goes (default ~/.local/share/mexerica/bin), and NUPHOS_LATEST_URL names
# another backend's /cli/latest. The installer does not modify PATH.
# `nuphos`, the command's old name, is installed beside it as the same file
# and keeps working for now.
set -eu
umask 077

DIR=${NUPHOS_INSTALL_DIR:-$HOME/.local/share/mexerica/bin}
VERSION=${NUPHOS_VERSION:-}
JOIN=${NUPHOS_JOIN_TOKEN:-}

fail() {
  echo "mexerica install: $*" >&2
  exit 1
}

# The usage message names no argument, so a misplaced token is never printed.
while [ $# -gt 0 ]; do
  case "$#:$1" in
    1:*) fail "usage: sh -s -- --join TOKEN [--api-url URL]" ;;
    *:--join) JOIN=$2 ;;
    *:--api-url) export NUPHOS_API_URL="$2" ;;
    *) fail "usage: sh -s -- --join TOKEN [--api-url URL]" ;;
  esac
  shift 2
done

case "$(uname -s)" in
  Darwin) os=apple-darwin ;;
  Linux) os=unknown-linux-musl ;;
  *) fail "unsupported system $(uname -s); build from source in apps/cli" ;;
esac
case "$(uname -m)" in
  x86_64 | amd64) arch=x86_64 ;;
  arm64 | aarch64) arch=aarch64 ;;
  *) fail "unsupported architecture $(uname -m)" ;;
esac
target="$arch-$os"
[ -n "${NUPHOS_DOWNLOAD_URL:-}" ] ||
  fail "no release of this CLI is published yet. Build it from source in apps/cli, or set NUPHOS_DOWNLOAD_URL to a mirror of the release assets."
tmp=$(mktemp -d)
staged=
trap 'rm -rf "$tmp"; if [ -n "$staged" ]; then rm -f "$staged"; fi' EXIT

if [ -z "$VERSION" ]; then
  latest=${NUPHOS_LATEST_URL:-https://api.mexerica.app/cli/latest}
  VERSION=$(curl -fsS "$latest" 2>"$tmp/latest.err") ||
    fail "could not look up the newest version at $latest: $(cat "$tmp/latest.err")
Set NUPHOS_VERSION=X.Y.Z to install a known version."
  case "$VERSION" in
    [0-9]*.[0-9]*.[0-9]*) ;;
    *) fail "unexpected answer from $latest: $VERSION" ;;
  esac
fi

base=$NUPHOS_DOWNLOAD_URL
asset="nuphos-$target.tar.gz"
echo "Installing mexerica $VERSION ($target) into $DIR"
curl -fsSL "$base/$asset" -o "$tmp/$asset" || fail "could not download $base/$asset"
curl -fsSL "$base/$asset.sha256" -o "$tmp/$asset.sha256" || fail "could not download the checksum"
expected=$(cut -d ' ' -f 1 "$tmp/$asset.sha256")
if command -v sha256sum >/dev/null 2>&1; then
  actual=$(sha256sum "$tmp/$asset" | cut -d ' ' -f 1)
else
  actual=$(shasum -a 256 "$tmp/$asset" | cut -d ' ' -f 1)
fi
[ "$expected" = "$actual" ] || fail "checksum mismatch for $asset"

# A release carries the CLI as `mexerica`; older ones only as `nuphos`.
tar -xzf "$tmp/$asset" -C "$tmp" mexerica 2>/dev/null || tar -xzf "$tmp/$asset" -C "$tmp" nuphos ||
  fail "missing CLI file in $asset"
cli="$tmp/mexerica"
[ -e "$cli" ] || cli="$tmp/nuphos"
[ -f "$cli" ] && [ ! -L "$cli" ] || fail "missing CLI file in $asset"
private=
if [ "$DIR" = "$HOME/.local/share/mexerica/bin" ]; then
  private=1
  DIR=$(cd -P "$HOME" && pwd -P)
  for component in .local share mexerica bin; do
    DIR="$DIR/$component"
    [ ! -L "$DIR" ] || fail "private CLI directory must not traverse a symbolic link"
    [ -d "$DIR" ] || mkdir "$DIR"
  done
else
  mkdir -p "$DIR"
fi
for name in mexerica nuphos; do
  [ ! -L "$DIR/$name" ] && [ ! -d "$DIR/$name" ] ||
    fail "private CLI destination must be a regular file"
done
# The old name is written only where it can only be ours: the private directory, a
# directory without one, one where it is the copy of the mexerica installed before, or
# one the caller declares the CLI's own with MEXERICA_INSTALL_ALIAS=1 (a Box's, whose
# host still starts `nuphos`). Elsewhere an existing `nuphos` may be another product.
alias=
if [ "$private" = 1 ] || [ "${MEXERICA_INSTALL_ALIAS:-}" = 1 ] || [ ! -e "$DIR/nuphos" ] ||
  { [ -f "$DIR/mexerica" ] && cmp -s "$DIR/mexerica" "$DIR/nuphos"; }; then
  alias=1
fi
staged=$(mktemp "$DIR/.mexerica.XXXXXX")
# Moved into place rather than overwritten, so a running CLI keeps working.
cat "$cli" >"$staged"
chmod 700 "$staged"
mv -f "$staged" "$DIR/mexerica"
if [ -n "$alias" ]; then
  staged=$(mktemp "$DIR/.nuphos.XXXXXX")
  cat "$cli" >"$staged"
  chmod 700 "$staged"
  mv -f "$staged" "$DIR/nuphos"
else
  echo "Left $DIR/nuphos as it was: it is not a copy of this CLI. Run mexerica instead." >&2
fi
staged=

echo "Installed $("$DIR/mexerica" --version)"
if [ -n "$JOIN" ]; then
  rm -rf "$tmp"
  NUPHOS_JOIN_TOKEN=$JOIN exec "$DIR/mexerica" agent
fi
