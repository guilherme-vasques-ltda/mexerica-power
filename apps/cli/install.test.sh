#!/bin/sh
# Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
# Runs install.sh against fake local releases: a new one that carries `mexerica`
# and an old one that only carries `nuphos`. Either way the private directory
# gets both names as regular files, the profile is left alone, and running it
# again updates in place. The releases are signed with a test key, built into a
# copy of install.sh in place of the release key; unsigned or altered ones are
# refused.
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

# The test key, in both forms install.sh checks: OpenSSL (.sig) and ssh-keygen (.sshsig).
openssl_ed25519=
if openssl version 2>/dev/null | grep -Eq '^OpenSSL [3-9]'; then
  openssl_ed25519=1
  openssl genpkey -algorithm ed25519 -out "$work/key.pem" 2>/dev/null
  pem=$(openssl pkey -in "$work/key.pem" -pubout)
else
  pem=unused
fi
ssh-keygen -q -t ed25519 -N '' -C test -f "$work/key"
ssh_line=$(cut -d ' ' -f 1,2 "$work/key.pub")
awk -v pem="$pem" -v ssh="$ssh_line" '
  /^RELEASE_KEY_PEM=/ { print "RELEASE_KEY_PEM=\047" pem "\047"; skip = 1; next }
  skip && /^-----END PUBLIC KEY-----/ { skip = 0; next }
  skip { next }
  /^RELEASE_KEY_SSH=/ { print "RELEASE_KEY_SSH=\047" ssh "\047"; next }
  { print }
' "$here/install.sh" >"$work/install.sh"
grep -q "$ssh_line" "$work/install.sh" || fail "the test key did not replace the release key"
install_sh="$work/install.sh"

# sign FILE NAME [KEY]: writes FILE.sig and FILE.sshsig, made for NAME, with the
# test key (or KEY, a key the installer does not trust).
sign() {
  { printf 'mexerica-release:%s\n' "$2" && cat "$1"; } >"$1.signed"
  if [ -n "$openssl_ed25519" ]; then
    openssl pkeyutl -sign -inkey "${3:-$work/key}.pem" -rawin -in "$1.signed" -out "$1.bin"
    openssl base64 -A -in "$1.bin" >"$1.sig"
    rm -f "$1.bin"
  fi
  ssh-keygen -q -Y sign -f "${3:-$work/key}" -n mexerica-release <"$1.signed" >"$1.sshsig" 2>/dev/null
  rm -f "$1.signed"
  [ -s "$1.sshsig" ] || fail "could not sign $1"
}

checksum() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1/$asset" >"$1/$asset.sha256"
  else
    shasum -a 256 "$1/$asset" >"$1/$asset.sha256"
  fi
  sign "$1/$asset.sha256" "cli/v$2/$asset.sha256"
}

# release NAME: a release whose archive carries the CLI under NAME.
release() {
  dir="$work/release-$1"
  mkdir -p "$dir" "$work/src-$1"
  printf '#!/bin/sh\necho "%s 0.0.0"\n' "$1" >"$work/src-$1/$1"
  chmod 755 "$work/src-$1/$1"
  tar -czf "$dir/$asset" -C "$work/src-$1" "$1"
  checksum "$dir" 0.0.0
}

# check NAME: installs the release carrying NAME twice into a fresh home.
check() {
  release "$1"
  home=$(mktemp -d "$work/home.XXXXXX")
  for _ in 1 2; do
    env -i HOME="$home" PATH=/usr/bin:/bin SHELL="$(command -v bash)" \
      NUPHOS_VERSION=0.0.0 NUPHOS_DOWNLOAD_URL="file://$work/release-$1" \
      sh "$install_sh" >/dev/null 2>&1 || fail "install.sh failed for a release with $1"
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
  sh "$install_sh" >/dev/null 2>&1 || fail "install.sh failed for an explicit directory"
[ "$("$dir/nuphos")" = "other 9.9.9" ] || fail "install.sh replaced another product's nuphos"
[ "$("$dir/mexerica")" = "mexerica 0.0.0" ] || fail "install.sh did not install mexerica beside it"
echo "ok: an explicit directory keeps another product's nuphos"

cp "$dir/mexerica" "$dir/nuphos"
printf '#!/bin/sh\necho "mexerica 0.0.1"\n' >"$work/src-mexerica/mexerica"
tar -czf "$work/release-mexerica/$asset" -C "$work/src-mexerica" mexerica
checksum "$work/release-mexerica" 0.0.1
env -i HOME="$home" PATH=/usr/bin:/bin NUPHOS_INSTALL_DIR="$dir" \
  NUPHOS_VERSION=0.0.1 NUPHOS_DOWNLOAD_URL="file://$work/release-mexerica" \
  sh "$install_sh" >/dev/null 2>&1 || fail "install.sh failed to update an explicit directory"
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
  NUPHOS_VERSION=0.0.1 NUPHOS_DOWNLOAD_URL="file://$work/release-mexerica" \
  sh "$install_sh" >/dev/null 2>&1 || fail "install.sh failed to update a Box"
[ "$("$dir/nuphos")" = "mexerica 0.0.1" ] || fail "a Box kept starting its old nuphos"
[ "$("$dir/mexerica")" = "mexerica 0.0.1" ] || fail "a Box did not get mexerica"
echo "ok: a Box updates the nuphos its host starts"

# install HOME [VAR=VALUE...]: runs the test install.sh into HOME's private directory.
install() {
  target_home=$1
  shift
  env -i HOME="$target_home" PATH="${shim:-}/usr/bin:/bin" "$@" sh "$install_sh" >"$work/out" 2>&1
}

# Where OpenSSL lacks ed25519 (macOS ships LibreSSL), ssh-keygen checks the signature.
mkdir -p "$work/shim"
printf '#!/bin/sh\necho "LibreSSL 3.3.6"\nexit 1\n' >"$work/shim/openssl"
chmod 755 "$work/shim/openssl"
shim="$work/shim:"
install "$(mktemp -d "$work/home.XXXXXX")" NUPHOS_VERSION=0.0.1 \
  NUPHOS_DOWNLOAD_URL="file://$work/release-mexerica" ||
  fail "install.sh did not check the signature with ssh-keygen: $(cat "$work/out")"
shim=
echo "ok: without ed25519 in OpenSSL, ssh-keygen checks the signature"

# The newest version is read only with a valid signature.
latest="$work/site/latest"
mkdir -p "$work/site"
printf '0.0.1\n' >"$latest"
sign "$latest" cli/latest
install "$(mktemp -d "$work/home.XXXXXX")" NUPHOS_LATEST_URL="file://$latest" \
  NUPHOS_DOWNLOAD_URL="file://$work/release-mexerica" ||
  fail "install.sh refused a signed newest version: $(cat "$work/out")"
printf '0.0.9\n' >"$latest"
install "$(mktemp -d "$work/home.XXXXXX")" NUPHOS_LATEST_URL="file://$latest" \
  NUPHOS_DOWNLOAD_URL="file://$work/release-mexerica" &&
  fail "install.sh accepted a newest version changed after signing"
grep -q "not signed by Mexerica" "$work/out" || fail "unexpected refusal: $(cat "$work/out")"
for version in '0.0.0.1' '0.0.0; echo' '1..2' '0.0.0suffix'; do
  printf '%s\n' "$version" >"$latest"
  sign "$latest" cli/latest
  install "$(mktemp -d "$work/home.XXXXXX")" NUPHOS_LATEST_URL="file://$latest" \
    NUPHOS_DOWNLOAD_URL="file://$work/release-mexerica" &&
    fail "install.sh accepted the version $version"
done
echo "ok: the newest version is read only when signed and of the form X.Y.Z"

# A checksum without a signature, or one by another key, installs nothing.
home=$(mktemp -d "$work/home.XXXXXX")
rm "$work/release-mexerica/$asset.sha256.sig" "$work/release-mexerica/$asset.sha256.sshsig"
install "$home" NUPHOS_VERSION=0.0.1 NUPHOS_DOWNLOAD_URL="file://$work/release-mexerica" &&
  fail "install.sh installed a release whose checksum is unsigned"
ssh-keygen -q -t ed25519 -N '' -C other -f "$work/other"
[ -z "$openssl_ed25519" ] || openssl genpkey -algorithm ed25519 -out "$work/other.pem" 2>/dev/null
sign "$work/release-mexerica/$asset.sha256" "cli/v0.0.1/$asset.sha256" "$work/other"
install "$home" NUPHOS_VERSION=0.0.1 NUPHOS_DOWNLOAD_URL="file://$work/release-mexerica" &&
  fail "install.sh installed a release signed by another key"
grep -q "checksum of $asset is not signed by Mexerica" "$work/out" ||
  fail "unexpected refusal: $(cat "$work/out")"
[ ! -e "$home/.local/share/mexerica/bin/mexerica" ] || fail "a refused release left a CLI behind"
# An authentic checksum of another release, served as this one's, installs nothing:
# the signature names the release it was made for.
sign "$work/release-mexerica/$asset.sha256" "cli/v0.0.2/$asset.sha256"
install "$home" NUPHOS_VERSION=0.0.1 NUPHOS_DOWNLOAD_URL="file://$work/release-mexerica" &&
  fail "install.sh installed a checksum signed for another release"
grep -q "checksum of $asset is not signed by Mexerica" "$work/out" ||
  fail "unexpected refusal: $(cat "$work/out")"
echo "ok: a checksum unsigned, signed by another key or for another release installs nothing"

# A local archive the caller has already checked, as `mexerica update` passes it.
home=$(mktemp -d "$work/home.XXXXXX")
install "$home" NUPHOS_VERSION=0.0.1 NUPHOS_ARCHIVE="$work/release-mexerica/$asset" ||
  fail "install.sh did not install a local archive: $(cat "$work/out")"
[ "$("$home/.local/share/mexerica/bin/mexerica")" = "mexerica 0.0.1" ] ||
  fail "the local archive was not installed"
echo "ok: a local archive installs without a download"

# Plain HTTP is refused before anything is read.
install "$(mktemp -d "$work/home.XXXXXX")" NUPHOS_VERSION=0.0.0 \
  NUPHOS_DOWNLOAD_URL="http://127.0.0.1:9/release" &&
  fail "install.sh read a release over plain HTTP"
grep -q "could not download" "$work/out" || fail "unexpected answer: $(cat "$work/out")"
echo "ok: plain HTTP is refused"

# An older announcement, authentically signed, never steps a newer CLI back.
home=$(mktemp -d "$work/home.XXXXXX")
install "$home" NUPHOS_VERSION=0.0.1 NUPHOS_ARCHIVE="$work/release-mexerica/$asset" ||
  fail "install.sh did not install a local archive: $(cat "$work/out")"
printf '0.0.0\n' >"$latest"
sign "$latest" cli/latest
release_old="$work/release-old"
mkdir -p "$release_old" "$work/src-old"
printf '#!/bin/sh\necho "mexerica 0.0.0"\n' >"$work/src-old/mexerica"
chmod 755 "$work/src-old/mexerica"
tar -czf "$release_old/$asset" -C "$work/src-old" mexerica
checksum "$release_old" 0.0.0
install "$home" NUPHOS_LATEST_URL="file://$latest" NUPHOS_DOWNLOAD_URL="file://$release_old" ||
  fail "install.sh failed on an older announcement: $(cat "$work/out")"
[ "$("$home/.local/share/mexerica/bin/mexerica")" = "mexerica 0.0.1" ] ||
  fail "an older announcement stepped the CLI back"
grep -q "newer than the published 0.0.0" "$work/out" || fail "unexpected answer: $(cat "$work/out")"
install "$home" NUPHOS_VERSION=0.0.0 NUPHOS_DOWNLOAD_URL="file://$release_old" ||
  fail "install.sh refused a version asked for: $(cat "$work/out")"
[ "$("$home/.local/share/mexerica/bin/mexerica")" = "mexerica 0.0.0" ] ||
  fail "NUPHOS_VERSION did not install the version asked for"
echo "ok: an older announcement leaves a newer CLI; NUPHOS_VERSION still installs any"

# A CLI that does not run here replaces nothing.
home=$(mktemp -d "$work/home.XXXXXX")
install "$home" NUPHOS_VERSION=0.0.1 NUPHOS_ARCHIVE="$work/release-mexerica/$asset" ||
  fail "install.sh did not install a local archive: $(cat "$work/out")"
printf '#!/bin/sh\nexit 3\n' >"$work/src-old/mexerica"
tar -czf "$work/broken.tar.gz" -C "$work/src-old" mexerica
install "$home" NUPHOS_VERSION=0.0.2 NUPHOS_ARCHIVE="$work/broken.tar.gz" &&
  fail "install.sh installed a CLI that does not run"
[ "$("$home/.local/share/mexerica/bin/mexerica")" = "mexerica 0.0.1" ] ||
  fail "a CLI that does not run replaced the working one"
[ -z "$(find "$home/.local/share/mexerica/bin" -name '.*' -type f)" ] || fail "a staged file was left behind"
echo "ok: a CLI that does not run replaces nothing"

# An update (MEXERICA_ONLY_NEWER=1) never steps a newer CLI back, even with a version
# named, and a released CLI of another version than announced is not installed.
home=$(mktemp -d "$work/home.XXXXXX")
install "$home" NUPHOS_VERSION=0.0.1 NUPHOS_ARCHIVE="$work/release-mexerica/$asset" ||
  fail "install.sh did not install a local archive: $(cat "$work/out")"
install "$home" NUPHOS_VERSION=0.0.0 MEXERICA_ONLY_NEWER=1 NUPHOS_ARCHIVE="$release_old/$asset" ||
  fail "an update failed on an older version: $(cat "$work/out")"
[ "$("$home/.local/share/mexerica/bin/mexerica")" = "mexerica 0.0.1" ] ||
  fail "an update stepped the CLI back"
install "$home" NUPHOS_VERSION=0.0.2 NUPHOS_ARCHIVE="$work/release-mexerica/$asset" &&
  fail "install.sh installed a CLI of another version than announced"
grep -q "is version 0.0.1, not 0.0.2" "$work/out" || fail "unexpected answer: $(cat "$work/out")"
echo "ok: an update never steps back, and the CLI must be the version announced"

# Two installs into one directory take turns.
home=$(mktemp -d "$work/home.XXXXXX")
mkdir -p "$home/.local/share/mexerica/bin/.mexerica-install.lock"
( sleep 2; rmdir "$home/.local/share/mexerica/bin/.mexerica-install.lock" ) &
install "$home" NUPHOS_VERSION=0.0.1 NUPHOS_ARCHIVE="$work/release-mexerica/$asset" ||
  fail "install.sh did not wait for the other install: $(cat "$work/out")"
wait
[ ! -e "$home/.local/share/mexerica/bin/.mexerica-install.lock" ] || fail "install.sh left its lock"
echo "ok: installs into one directory take turns"

# A lock is never taken from another install; a CLI that exits with an error after
# printing its version replaces nothing; and a join leaves no lock behind.
home=$(mktemp -d "$work/home.XXXXXX")
bin="$home/.local/share/mexerica/bin"
install "$home" NUPHOS_VERSION=0.0.1 NUPHOS_ARCHIVE="$work/release-mexerica/$asset" ||
  fail "install.sh did not install a local archive: $(cat "$work/out")"
printf '#!/bin/sh\necho "mexerica 0.0.2"\nexit 4\n' >"$work/src-old/mexerica"
tar -czf "$work/failing.tar.gz" -C "$work/src-old" mexerica
install "$home" NUPHOS_VERSION=0.0.2 NUPHOS_ARCHIVE="$work/failing.tar.gz" &&
  fail "install.sh installed a CLI that fails after printing its version"
[ "$("$bin/mexerica")" = "mexerica 0.0.1" ] || fail "a failing CLI replaced the working one"
printf '#!/bin/sh\ncase "$1" in --version) echo "mexerica 0.0.3";; agent) echo "joined $NUPHOS_JOIN_TOKEN";; esac\n' \
  >"$work/src-old/mexerica"
tar -czf "$work/join.tar.gz" -C "$work/src-old" mexerica
install "$home" NUPHOS_VERSION=0.0.3 NUPHOS_ARCHIVE="$work/join.tar.gz" NUPHOS_JOIN_TOKEN=t0k ||
  fail "install.sh did not join: $(cat "$work/out")"
grep -q "joined t0k" "$work/out" || fail "the join did not run: $(cat "$work/out")"
[ ! -e "$bin/.mexerica-install.lock" ] || fail "a join left the install lock behind"
echo "ok: a CLI failing after its version replaces nothing, and a join leaves no lock"

