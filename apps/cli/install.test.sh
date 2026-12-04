#!/bin/sh
# Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
# Runs install.sh against fake local releases: a new one that carries `mexerica`
# and an old one that only carries `nuphos`. Either way the private directory
# gets both names as regular files, the profile is left alone, and running it
# again updates in place.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

case "$(uname -s)" in
  Darwin) os=apple-darwin ;;
  *) os=unknown-linux-musl ;;
esac
case "$(uname -m)" in
  x86_64 | amd64) arch=x86_64 ;;
  *) arch=aarch64 ;;
esac
asset=nuphos-$arch-$os.tar.gz

fail() {
  echo "FAIL: $*" >&2
  exit 1
}

# release NAME: a release whose archive carries the CLI under NAME.
release() {
  dir="$work/release-$1"
  mkdir -p "$dir" "$work/src-$1"
  printf '#!/bin/sh\necho "%s 0.0.0"\n' "$1" >"$work/src-$1/$1"
  chmod 755 "$work/src-$1/$1"
  tar -czf "$dir/$asset" -C "$work/src-$1" "$1"
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$dir/$asset" >"$dir/$asset.sha256"
  else
    shasum -a 256 "$dir/$asset" >"$dir/$asset.sha256"
  fi
}

# check NAME: installs the release carrying NAME twice into a fresh home.
check() {
  release "$1"
  home=$(mktemp -d "$work/home.XXXXXX")
  for _ in 1 2; do
    env -i HOME="$home" PATH=/usr/bin:/bin SHELL="$(command -v bash)" \
      NUPHOS_VERSION=0.0.0 NUPHOS_DOWNLOAD_URL="file://$work/release-$1" \
      sh "$here/install.sh" >/dev/null 2>&1 || fail "install.sh failed for a release with $1"
  done
  bin="$home/.local/share/mexerica/bin"
  for name in mexerica nuphos; do
    [ -f "$bin/$name" ] && [ ! -L "$bin/$name" ] || fail "$1: $name is not a regular file in $bin"
    [ -x "$bin/$name" ] || fail "$1: $name is not executable"
    [ "$("$bin/$name")" = "$1 0.0.0" ] || fail "$1: $name is not the released CLI"
  done
  [ -z "$(find "$bin" -name '.*' -type f)" ] || fail "$1: a staged file was left behind"
  for profile in .profile .bash_profile .bashrc .zprofile .zshrc; do
    [ ! -e "$home/$profile" ] || fail "$1: install.sh wrote ~/$profile"
  done
  echo "ok: a release with $1 installs mexerica and nuphos and leaves the profile alone"
}

check mexerica
check nuphos

# An explicit directory may hold another product's `nuphos`: it is left as it was,
# while a `nuphos` that is the copy of an earlier mexerica is updated with it.
home=$(mktemp -d "$work/home.XXXXXX")
dir="$home/bin"
mkdir -p "$dir"
printf '#!/bin/sh\necho "other 9.9.9"\n' >"$dir/nuphos"
chmod 755 "$dir/nuphos"
env -i HOME="$home" PATH=/usr/bin:/bin NUPHOS_INSTALL_DIR="$dir" \
  NUPHOS_VERSION=0.0.0 NUPHOS_DOWNLOAD_URL="file://$work/release-mexerica" \
  sh "$here/install.sh" >/dev/null 2>&1 || fail "install.sh failed for an explicit directory"
[ "$("$dir/nuphos")" = "other 9.9.9" ] || fail "install.sh replaced another product's nuphos"
[ "$("$dir/mexerica")" = "mexerica 0.0.0" ] || fail "install.sh did not install mexerica beside it"
echo "ok: an explicit directory keeps another product's nuphos"

cp "$dir/mexerica" "$dir/nuphos"
printf '#!/bin/sh\necho "mexerica 0.0.1"\n' >"$work/src-mexerica/mexerica"
tar -czf "$work/release-mexerica/$asset" -C "$work/src-mexerica" mexerica
if command -v sha256sum >/dev/null 2>&1; then
  sha256sum "$work/release-mexerica/$asset" >"$work/release-mexerica/$asset.sha256"
else
  shasum -a 256 "$work/release-mexerica/$asset" >"$work/release-mexerica/$asset.sha256"
fi
env -i HOME="$home" PATH=/usr/bin:/bin NUPHOS_INSTALL_DIR="$dir" \
  NUPHOS_VERSION=0.0.0 NUPHOS_DOWNLOAD_URL="file://$work/release-mexerica" \
  sh "$here/install.sh" >/dev/null 2>&1 || fail "install.sh failed to update an explicit directory"
[ "$("$dir/nuphos")" = "mexerica 0.0.1" ] || fail "install.sh did not update its own nuphos copy"
echo "ok: an explicit directory updates the nuphos copy it installed"

# A Box's ~/.local/bin holds the `nuphos` its host starts, from before the rename: the Box
# declares the directory the CLI's own, so that `nuphos` is updated too.
home=$(mktemp -d "$work/home.XXXXXX")
dir="$home/.local/bin"
mkdir -p "$dir"
printf '#!/bin/sh\necho "nuphos 0.0.0-old"\n' >"$dir/nuphos"
chmod 755 "$dir/nuphos"
env -i HOME="$home" PATH=/usr/bin:/bin NUPHOS_INSTALL_DIR="$dir" MEXERICA_INSTALL_ALIAS=1 \
  NUPHOS_VERSION=0.0.0 NUPHOS_DOWNLOAD_URL="file://$work/release-mexerica" \
  sh "$here/install.sh" >/dev/null 2>&1 || fail "install.sh failed to update a Box"
[ "$("$dir/nuphos")" = "mexerica 0.0.1" ] || fail "a Box kept starting its old nuphos"
[ "$("$dir/mexerica")" = "mexerica 0.0.1" ] || fail "a Box did not get mexerica"
echo "ok: a Box updates the nuphos its host starts"
