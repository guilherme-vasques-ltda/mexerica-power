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
# Releases come from https://download.mexerica.app/cli: `latest` names the newest
# and `v<version>/` holds its files. NUPHOS_DOWNLOAD_URL points at a mirror of one
# release's files instead, NUPHOS_VERSION=X.Y.Z pins a version, NUPHOS_INSTALL_DIR
# changes where it goes (default ~/.local/share/mexerica/bin), and
# NUPHOS_LATEST_URL names another place that answers the newest version. The
# installer does not modify PATH.
#
# Wherever the files come from, the newest version and each archive's checksum
# must carry a valid signature by the Mexerica release key built in below, made
# for that very file (its place on the download site, such as
# cli/v1.2.3/nuphos-<target>.tar.gz.sha256, is part of what is signed): `<file>.sig`,
# checked with OpenSSL 3, or `<file>.sshsig`, checked with ssh-keygen where
# OpenSSL is older or LibreSSL (macOS). Nothing unsigned is installed.
# NUPHOS_ARCHIVE installs a local release archive the caller has already checked,
# as `mexerica update` does after checking it the same way.
# `nuphos`, the command's old name, is installed beside it as the same file
# and keeps working for now.
set -eu
umask 077

DIR=${NUPHOS_INSTALL_DIR:-$HOME/.local/share/mexerica/bin}
VERSION=${NUPHOS_VERSION:-}
from_latest=
JOIN=${NUPHOS_JOIN_TOKEN:-}

fail() {
  echo "mexerica install: $*" >&2
  exit 1
}

# The public half of the Mexerica release key.
RELEASE_KEY_PEM='-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAiN5D/AbC+Naup838PgMN0bnkoY038wXjff6fi+89zxw=
-----END PUBLIC KEY-----'
RELEASE_KEY_SSH='ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIIjeQ/wGwvjWrqfN/D4DDdG55KGNN/MF433+n4vvPc8c'

# Only HTTPS (or a local file:// mirror), and no redirects: every file is read
# from exactly the address named.
fetch() {
  curl -fsS --proto '=https,file' --max-redirs 0 "$@"
}

# The same versions `mexerica update` accepts: three numeric parts.
stable_version() {
  case "$1" in
    '' | *[!0-9.]* | .* | *. | *..*) return 1 ;;
  esac
  [ "$(printf '%s' "$1" | tr -cd . | wc -c | tr -d ' ')" = 2 ]
}

# newer A B: whether version A is newer than version B.
newer() {
  awk -v a="$1" -v b="$2" 'BEGIN {
    split(a, x, "."); split(b, y, ".")
    for (i = 1; i <= 3; i++) if (x[i] + 0 != y[i] + 0) exit !(x[i] + 0 > y[i] + 0)
    exit 1
  }'
}

# verified FILE URL NAME: whether FILE, read from URL, carries the release
# signature made for NAME, its place on the download site.
verified() {
  { printf 'mexerica-release:%s\n' "$3" && cat "$1"; } >"$1.signed"
  if openssl version 2>/dev/null | grep -Eq '^OpenSSL [3-9]'; then
    fetch "$2.sig" -o "$1.sig" 2>/dev/null || return 1
    printf '%s\n' "$RELEASE_KEY_PEM" >"$tmp/release.pem"
    openssl base64 -d -A -in "$1.sig" -out "$1.sig.bin" 2>/dev/null &&
      openssl pkeyutl -verify -pubin -inkey "$tmp/release.pem" -rawin -in "$1.signed" \
        -sigfile "$1.sig.bin" >/dev/null 2>&1
  elif command -v ssh-keygen >/dev/null 2>&1 &&
    ! ssh-keygen -Y verify 2>&1 | grep -Eqi 'illegal|unknown|invalid'; then
    fetch "$2.sshsig" -o "$1.sshsig" 2>/dev/null || return 1
    printf 'mexerica-release %s\n' "$RELEASE_KEY_SSH" >"$tmp/release.allowed"
    ssh-keygen -Y verify -f "$tmp/release.allowed" -I mexerica-release -n mexerica-release \
      -s "$1.sshsig" <"$1.signed" >/dev/null 2>&1
  else
    fail "checking the release signature needs OpenSSL 3 or OpenSSH 8.1 or later"
  fi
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
downloads=https://download.mexerica.app/cli
tmp=$(mktemp -d)
staged=
locked=
trap 'rm -rf "$tmp"; if [ -n "$staged" ]; then rm -f "$staged"; fi; if [ -n "$locked" ]; then rmdir "$locked"; fi' EXIT

asset="nuphos-$target.tar.gz"
if [ -n "${NUPHOS_ARCHIVE:-}" ]; then
  stable_version "$VERSION" || fail "set NUPHOS_VERSION=X.Y.Z to install a local archive"
  cp "$NUPHOS_ARCHIVE" "$tmp/$asset" || fail "could not read $NUPHOS_ARCHIVE"
else
  if [ -z "$VERSION" ]; then
    latest=${NUPHOS_LATEST_URL:-$downloads/latest}
    fetch "$latest" -o "$tmp/latest" 2>"$tmp/latest.err" ||
      fail "could not look up the newest version at $latest: $(cat "$tmp/latest.err")
Set NUPHOS_VERSION=X.Y.Z to install a known version."
    verified "$tmp/latest" "$latest" cli/latest || fail "the newest version at $latest is not signed by Mexerica"
    VERSION=$(tr -d '\n' <"$tmp/latest")
    from_latest=1
  fi
  stable_version "$VERSION" || fail "unexpected version: $VERSION"
  base=${NUPHOS_DOWNLOAD_URL:-$downloads/v$VERSION}
  echo "Downloading mexerica $VERSION ($target)"
  fetch "$base/$asset.sha256" -o "$tmp/$asset.sha256" || fail "could not download the checksum"
  verified "$tmp/$asset.sha256" "$base/$asset.sha256" "cli/v$VERSION/$asset.sha256" ||
    fail "the checksum of $asset is not signed by Mexerica"
  fetch "$base/$asset" -o "$tmp/$asset" || fail "could not download $base/$asset"
  expected=$(cut -d ' ' -f 1 "$tmp/$asset.sha256")
  if command -v sha256sum >/dev/null 2>&1; then
    actual=$(sha256sum "$tmp/$asset" | cut -d ' ' -f 1)
  else
    actual=$(shasum -a 256 "$tmp/$asset" | cut -d ' ' -f 1)
  fi
  [ "$expected" = "$actual" ] || fail "checksum mismatch for $asset"
fi
echo "Installing mexerica $VERSION ($target) into $DIR"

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
# One install at a time in a directory, so two updates that overlap cannot finish
# in the wrong order. The lock is never taken from another install: one that was
# killed outright leaves it, and it is removed by hand.
lock="$DIR/.mexerica-install.lock"
tries=0
until mkdir "$lock" 2>/dev/null; do
  tries=$((tries + 1))
  [ "$tries" -lt 120 ] || fail "another install into $DIR is still running.
If none is, remove $lock and run this again."
  sleep 1
done
locked=$lock

# The newest version announced, or an update (MEXERICA_ONLY_NEWER=1, as `mexerica
# update` runs it), never replaces a newer CLI already here: an older announcement
# served again must not step it back. NUPHOS_VERSION alone asks for any version.
current=
if { [ -n "$from_latest" ] || [ "${MEXERICA_ONLY_NEWER:-}" = 1 ]; } && [ -f "$DIR/mexerica" ]; then
  # A CLI here whose version cannot be read is not replaced by an update.
  output=$("$DIR/mexerica" --version 2>/dev/null) ||
    fail "could not read the version of $DIR/mexerica; set NUPHOS_VERSION=X.Y.Z to replace it"
  current=$(printf '%s\n' "$output" | awk '{ print $NF }')
  stable_version "$current" ||
    fail "could not read the version of $DIR/mexerica; set NUPHOS_VERSION=X.Y.Z to replace it"
fi
if [ -n "$current" ] && newer "$current" "$VERSION"; then
  echo "Left mexerica $current as it was: it is newer than the published $VERSION."
else
  staged=$(mktemp "$DIR/.mexerica.XXXXXX")
  # Moved into place rather than overwritten, so a running CLI keeps working, and
  # only once it runs here.
  cat "$cli" >"$staged"
  chmod 700 "$staged"
  output=$("$staged" --version 2>/dev/null) || fail "the downloaded CLI does not run on this computer"
  staged_version=$(printf '%s\n' "$output" | awk '{ print $NF }')
  [ "$staged_version" = "$VERSION" ] ||
    fail "the downloaded CLI is version ${staged_version:-unknown}, not $VERSION"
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
fi

installed=$("$DIR/mexerica" --version) || fail "the installed CLI does not run"
echo "Installed $installed"
# The lock is released here: exec below replaces this shell, so its EXIT trap never runs.
rmdir "$locked"
locked=
if [ -n "$JOIN" ]; then
  rm -rf "$tmp"
  NUPHOS_JOIN_TOKEN=$JOIN exec "$DIR/mexerica" agent
fi
