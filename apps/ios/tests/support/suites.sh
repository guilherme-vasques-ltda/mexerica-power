# Sourced by tests/run.sh. Its lines stay "swiftc … -o binary" then "binary args", but the compiles,
# nearly all of the time, share this computer's cores. The suites then run one at a time, in the
# order written, once the script has read its last line. Works in the Mac's own bash 3.2.
# Each compile is one process (-wmo): by default swiftc starts one per core and each reads every
# file again, so a suite per core meant cores times cores of them, more than a hosted Mac's memory.
suites_dir=$(mktemp -d)
suites_max=$(getconf _NPROCESSORS_ONLN)
: > "$suites_dir/order"

# Compiles in the background, and leaves at the output path a stand-in that only notes the call.
swiftc() {
  local out="" previous="" arg name
  local args=()
  for arg in "$@"; do
    if [ "$previous" = -o ]; then
      out=$arg
      arg="$suites_dir/$(basename "$out")"
    fi
    args+=("$arg")
    previous=$arg
  done
  [ -n "$out" ] || { echo "suites.sh: swiftc without -o" >&2; return 1; }
  name=$(basename "$out")
  [ ! -e "$suites_dir/$name.compiling" ] || { echo "suites.sh: two suites are named $name" >&2; return 1; }
  : > "$suites_dir/$name.compiling"
  while [ "$(jobs -rp | wc -l)" -ge "$suites_max" ]; do sleep 0.2; done
  (
    status=0
    command swiftc -wmo "${args[@]}" > "$suites_dir/$name.log" 2>&1 || status=$?
    echo "$status" > "$suites_dir/$name.status"
  ) &
  printf '#!/bin/bash\n{ printf "%%q " "$0" "$@"; echo; } >> %q\n' "$suites_dir/order" > "$out"
  chmod +x "$out"
}

# Runs what was noted, in order, and stops at the first compile or suite that fails.
run_suites() {
  local line out name
  wait
  for name in "$suites_dir"/*.compiling; do
    [ -e "$name" ] || break
    name=$(basename "$name" .compiling)
    cat "$suites_dir/$name.log"
    [ "$(cat "$suites_dir/$name.status")" = 0 ] || { echo "error: $name did not compile" >&2; return 1; }
  done
  while IFS= read -r line <&3; do
    eval "set -- $line"
    out=$1
    name=$(basename "$out")
    [ ! -e "$suites_dir/$name" ] || mv -f "$suites_dir/$name" "$out"
    "$@" 3<&- || { echo "FAIL: $name" >&2; return 1; }
  done 3< "$suites_dir/order"
}

# At the script's end, wherever a suite was added, so none is noted and never run.
finish_suites() {
  local status=$1
  if [ "$status" = 0 ]; then run_suites || status=1; fi
  # shellcheck disable=SC2046
  [ -z "$(jobs -rp)" ] || kill $(jobs -rp) 2> /dev/null || true
  rm -rf "$suites_dir"
  return "$status"
}
