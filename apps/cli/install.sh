#!/bin/sh
# Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
# Installs or updates the `nuphos` CLI from a release:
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
set -eu
umask 077

DIR=${NUPHOS_INSTALL_DIR:-$HOME/.local/share/mexerica/bin}
VERSION=${NUPHOS_VERSION:-}
JOIN=${NUPHOS_JOIN_TOKEN:-}

fail() {
  echo "nuphos install: $*" >&2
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
echo "Installing nuphos $VERSION ($target) into $DIR"
curl -fsSL "$base/$asset" -o "$tmp/$asset" || fail "could not download $base/$asset"
curl -fsSL "$base/$asset.sha256" -o "$tmp/$asset.sha256" || fail "could not download the checksum"
expected=$(cut -d ' ' -f 1 "$tmp/$asset.sha256")
if command -v sha256sum >/dev/null 2>&1; then
  actual=$(sha256sum "$tmp/$asset" | cut -d ' ' -f 1)
else
  actual=$(shasum -a 256 "$tmp/$asset" | cut -d ' ' -f 1)
fi
[ "$expected" = "$actual" ] || fail "checksum mismatch for $asset"

tar -xzf "$tmp/$asset" -C "$tmp" nuphos
[ -f "$tmp/nuphos" ] && [ ! -L "$tmp/nuphos" ] || fail "missing CLI file in $asset"
if [ "$DIR" = "$HOME/.local/share/mexerica/bin" ]; then
  DIR=$(cd -P "$HOME" && pwd -P)
  for component in .local share mexerica bin; do
    DIR="$DIR/$component"
    [ ! -L "$DIR" ] || fail "private CLI directory must not traverse a symbolic link"
    [ -d "$DIR" ] || mkdir "$DIR"
  done
else
  mkdir -p "$DIR"
fi
[ ! -L "$DIR/nuphos" ] && [ ! -d "$DIR/nuphos" ] ||
  fail "private CLI destination must be a regular file"
staged=$(mktemp "$DIR/.nuphos.XXXXXX")
# Moved into place rather than overwritten, so a running nuphos keeps working.
cat "$tmp/nuphos" >"$staged"
chmod 700 "$staged"
mv -f "$staged" "$DIR/nuphos"
staged=

echo "Installed $("$DIR/nuphos" --version)"
if [ -n "$JOIN" ]; then
  rm -rf "$tmp"
  NUPHOS_JOIN_TOKEN=$JOIN exec "$DIR/nuphos" agent
fi
