#!/bin/bash -p
set -euo pipefail
export PATH=/usr/bin:/bin LC_ALL=C
umask 077

fail() {
  printf '%s\n' 'Engine Box image bootstrap refused.' >&2
  exit 1
}

protected() {
  local path=$1 mode
  [[ "$path" == /* && "$path" == "$(realpath -e -- "$path")" ]] || fail
  while [[ "$path" != / ]]; do
    [[ "$(stat -c %u -- "$path")" == 0 ]] || fail
    mode=$(stat -c %a -- "$path")
    (( (8#$mode & 06022) == 0 )) || fail
    path=$(dirname -- "$path")
  done
}

[[ $# == 4 && $EUID == 0 ]] || fail
cli=$1
cache=$2
api=$3
confinement=$4
[[ "$api" == https://* && "$api" != *[[:space:]]* && ${#api} -le 512 ]] || fail
scripts=$(dirname -- "$(realpath -e -- "${BASH_SOURCE[0]}")")
for path in /opt "$scripts" "$cli" "$cache" "$confinement"; do protected "$path"; done
[[ -f "$confinement" && $(stat -c %h -- "$confinement") == 1 ]] || fail
for name in worker engine-host pi-child; do
  protected "$scripts/$name"
  [[ -f "$scripts/$name" && $(stat -c %h -- "$scripts/$name") == 1 ]] || fail
done
[[ -f "$cli" && -x "$cli" && $(stat -c %h -- "$cli") == 1 && -d "$cache" ]] || fail
invalid=$(find "$cache" \( ! -uid 0 -o -perm /6022 -o -type f -links +1 -o \( ! -type d ! -type f \) \) -print -quit) || fail
[[ -z "$invalid" ]] || fail

case "$(uname -m)" in
  x86_64) platform=linux-x64 ;;
  aarch64) platform=linux-arm64 ;;
  *) fail ;;
esac
version=$(/usr/bin/env -i PATH=/usr/bin:/bin LANG=C "$cli" --version)
version=${version#mexerica }
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+([+-][a-zA-Z0-9.-]+)?$ ]] || fail

destination=/opt/mexerica-box
[[ ! -e "$destination" && ! -L "$destination" ]] || fail
stage=$(mktemp -d /opt/.mexerica-box.XXXXXXXX)
trap 'rm -rf -- "$stage"' EXIT

install -m 0755 -- "$cli" "$stage/mexerica"
install -m 0444 -- "$confinement" "$stage/box-confinement.node"
install -m 0755 -- "$scripts/worker" "$scripts/engine-host" "$scripts/pi-child" "$stage/"
printf '%s\n' "$api" > "$stage/api-origin"
chmod 0644 -- "$stage/api-origin"
runtime=$stage/runtime/$platform-v$version
install -d -m 0755 -- "$stage/runtime"
cp -a -- "$cache" "$runtime"
receipt=$runtime/.receipt-$version
[[ -d "$receipt" && -f "$runtime/.version" ]] || fail
chmod 0755 -- "$runtime" "$receipt"
chmod 0644 -- "$runtime/.version" "$receipt/archive" "$receipt/checksum" "$receipt/signature"
unreadable=$(find "$runtime" \( \( -type f ! -perm -0004 \) -o \( -type d ! -perm -0001 \) \) -print -quit) || fail
[[ -z "$unreadable" ]] || fail

/usr/bin/env -i PATH=/usr/bin:/bin LANG=C "$stage/mexerica" engine-box-local verify "$runtime" || fail
(
  cd -- "$stage"
  sha256sum worker engine-host pi-child box-confinement.node > wrappers.sha256
)
chmod 0644 -- "$stage/wrappers.sha256"
chmod 0755 -- "$stage"
mv -T --no-clobber -- "$stage" "$destination"
[[ ! -e "$stage" ]] || fail
trap - EXIT
printf '%s\n' "$destination/wrappers.sha256"
