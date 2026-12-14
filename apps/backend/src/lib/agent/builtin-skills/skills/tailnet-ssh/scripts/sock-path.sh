# Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
# Derive a short socket path shared by connect.sh and disconnect.sh.
# A private 0700 directory keeps the path independent of the length of HOME.

_nuphos_ts_sock_dir() {
  local d="/tmp/nuphos-ts-$(id -u)"
  if [ ! -e "$d" ] && [ ! -L "$d" ]; then
    mkdir -m 700 "$d"
  fi
  if [ ! -d "$d" ] || [ -L "$d" ] || [ ! -O "$d" ]; then
    echo "Refusing unsafe socket directory: $d" >&2
    return 1
  fi
  local mode
  mode=$(python3 -c 'import os, stat, sys; print(oct(stat.S_IMODE(os.lstat(sys.argv[1]).st_mode)))' "$d")
  if [ "$mode" != "0o700" ]; then
    echo "Refusing socket directory with mode $mode (expected 0o700): $d" >&2
    return 1
  fi
  printf '%s\n' "$d"
}

nuphos_tailnet_sock_path() {
  local sock_dir home_hash
  sock_dir="$(_nuphos_ts_sock_dir)" || return 1
  home_hash=$(python3 -c 'import hashlib, os; print(hashlib.sha256(os.environ["HOME"].encode()).hexdigest()[:12])')
  printf '%s/nuphos-ts-%s.sock\n' "$sock_dir" "$home_hash"
}
