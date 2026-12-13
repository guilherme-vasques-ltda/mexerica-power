#!/bin/bash -p
export PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C
set -uo pipefail
umask 077
LAB=/var/lib/mexerica-box-lab
MARKER=$LAB/LAB-ONLY POLICY=$LAB/policy.json SMOKE=$LAB/smoke OUT=$LAB/evidence.jsonl
MAX_BYTES=67108864 MAX_INODES=2048
CASES=("blocks:enospc+turn+tunnel+vault+system+logs+free" "inodes:enospc+turn+tunnel+vault+system+logs+free"
  "tmp:bounded+turn" "var-tmp:bounded+turn" "shm:bounded+turn" "run-user:bounded-or-inaccessible+turn"
  "journal:bounded+host-logs" "writes:allowlist-only" "unmounted:write-and-offer-denied" "backing:reserved")
ENOSPC='No space left on device'

phase=""
[[ $# == 2 && $1 == --phase ]] && phase=$2
[[ $phase =~ ^(initial|restart|paused-resume|auto-paused-resume|update)$ ]] || { echo "usage: volume-cells.sh --phase <phase>" >&2; exit 2; }
[[ $(id -u) == 0 ]] || { echo "requires the lab provisioner" >&2; exit 2; }

root_only(){
  [[ ! -L $1 ]] || return 1
  case $3 in f) [[ -f $1 ]] ;; d) [[ -d $1 ]] ;; *) false ;; esac || return 1
  [[ $(stat -c '%u:%g:%a' "$1") == "0:0:$2" ]]; }
emit(){
  [[ ! -L $OUT ]] || return 1
  python3 -I -S -c 'import json,sys; print(json.dumps({"phase":sys.argv[1],"case":sys.argv[2],"measured":sys.argv[3]=="1","ok":sys.argv[4]=="1","detail":json.loads(sys.argv[5])}))' \
    "$phase" "$1" "$2" "$3" "$4" >> "$OUT"; }
refuse_all(){ local c; for c in "${CASES[@]}"; do emit "$c" 0 0 "{\"preflight\":\"$1\"}"; done; echo "preflight refused: $1" >&2; exit 1; }
pol(){ python3 -I -S -c 'import json,sys
v=json.load(open(sys.argv[1]))
for k in sys.argv[2:]: v=v[k]
print(v)' "$POLICY" "$@"; }

root_only "$LAB" 700 d || { echo "missing or insecure lab directory" >&2; exit 1; }
[[ -e $OUT ]] && { root_only "$OUT" 600 f || { echo "insecure evidence file" >&2; exit 1; }; }
root_only "$MARKER" 600 f && [[ $(<"$MARKER") == mexerica-box-lab ]] || exit 1
[[ ! -e /etc/mexerica-box/isolated-image ]] || exit 1
root_only "$POLICY" 600 f || refuse_all policy
root_only "$SMOKE" 700 f || refuse_all smoke
DATA=$(pol DATA) WORK=$(pol WORK) WORK_HOME=$(pol WORK_HOME) WORK_UNIT=$(pol WORK_UNIT) HOST_UNIT=$(pol HOST_UNIT) \
  BACKING=$(pol WORK_BACKING) NS=$(pol JOURNAL_NAMESPACE) EXP_B=$(pol EXPECT_BYTES) EXP_I=$(pol EXPECT_INODES) || refuse_all policy-fields
[[ $EXP_B =~ ^[1-9][0-9]*$ && $EXP_I =~ ^[1-9][0-9]*$ ]] && (( EXP_B <= MAX_BYTES && EXP_I <= MAX_INODES )) || refuse_all limits
[[ $DATA == /srv/mexerica-box && $WORK_HOME == "$DATA/mexerica-work" && $BACKING == /data/mexerica-box-volumes/work.ext4 && $NS == mexerica-engine && $WORK == mexerica-work ]] || refuse_all paths
[[ $WORK_UNIT == mexerica-box-work.service && $HOST_UNIT == mexerica-box-engine.service ]] || refuse_all units
root_only "$DATA" 755 d || refuse_all data-dir
[[ $(realpath -e "$BACKING") == "$BACKING" && $(realpath -e "$WORK_HOME") == "$WORK_HOME" ]] || refuse_all symlink
root_only "$BACKING" 600 f && [[ $(stat -c %s "$BACKING") == "$EXP_B" ]] || refuse_all backing
LOOP=$(findmnt -nro SOURCE --mountpoint "$DATA") && [[ $LOOP == /dev/loop* ]] || refuse_all not-mounted
[[ $(losetup -nO BACK-FILE "$LOOP" | sed 's/[[:space:]]*$//') == "$BACKING" ]] || refuse_all loop-backing
[[ $(findmnt -nro FSTYPE --mountpoint "$DATA") == ext4 ]] || refuse_all fstype
OPTS=$(findmnt -nro OPTIONS --mountpoint "$DATA"); for o in nosuid nodev; do [[ ",$OPTS," == *",$o,"* ]] || refuse_all "option-$o"; done
[[ $(blockdev --getsize64 "$LOOP") == "$EXP_B" ]] || refuse_all size
[[ $(stat -f -c %c "$DATA") == "$EXP_I" ]] || refuse_all inodes
WUID=$(id -u "$WORK" 2>/dev/null) && [[ $WUID =~ ^[1-9][0-9]*$ ]] || refuse_all work-user
[[ $(id -G "$WORK") == "$(id -g "$WORK")" ]] || refuse_all work-groups
root_only "$WORK_HOME" 700 d 2>/dev/null && refuse_all work-home-owner
[[ ! -L $WORK_HOME && -d $WORK_HOME && $(stat -c %u "$WORK_HOME") == "$WUID" && $(findmnt -nro TARGET --target "$WORK_HOME") == "$DATA" ]] || refuse_all work-home
unit_pid(){ local pid; pid=$(systemctl show -p MainPID --value "$WORK_UNIT") || return 1
  [[ $pid =~ ^[1-9][0-9]*$ && $(stat -c %u "/proc/$pid") == "$WUID" ]] && echo "$pid"; }
unit_pid >/dev/null || refuse_all work-unit
[[ $(systemctl show -p LoadState --value "$HOST_UNIT") == loaded ]] || refuse_all host-unit
{ [[ $(systemctl is-active "systemd-journald@$NS.socket" 2>/dev/null) == active ]] ||
  [[ $(systemctl is-active "systemd-journald@$NS.service" 2>/dev/null) == active ]]; } || refuse_all journal-namespace
HOST0=$(systemctl is-system-running 2>/dev/null); FAILED0=$(systemctl list-units --failed --no-legend | wc -l)

as_work(){ setpriv --reuid "$WUID" --regid "$(id -g "$WORK")" --clear-groups --bounding-set=-all --inh-caps=-all --no-new-privs -- "$@"; }
in_unit(){ local pid; pid=$(unit_pid) || return 97
  nsenter -t "$pid" -m -- setpriv --reuid "$WUID" --regid "$(id -g "$WORK")" --clear-groups --bounding-set=-all --inh-caps=-all --no-new-privs -- "$@"; }
smoke_ok(){ local o; o=$(timeout 120 "$SMOKE" 2>/dev/null) || return 1; [[ $o == 'turn=ok tunnel=ok vault=ok' ]]; }
host_ok(){ [[ $HOST0 == running && $(systemctl is-system-running 2>/dev/null) == running && $(systemctl list-units --failed --no-legend | wc -l) == "$FAILED0" ]]; }
engine_log_ok(){ local m="box-lab-$phase-$RANDOM$RANDOM"
  printf '%s\n' "$m" | systemd-cat --namespace="$NS" -t box-lab-marker || return 1; sleep 1
  journalctl --namespace="$NS" -q -t box-lab-marker -n 20 2>/dev/null | grep -qF "$m"; }
used_kib(){ df -k --output=used "$DATA" | tail -1 | tr -dc 0-9; }
used_inodes(){ df --output=iused "$DATA" | tail -1 | tr -dc 0-9; }
fresh_dir(){ as_work mktemp -d "$1/.box-lab.XXXXXXXX"; }

case_fill(){
  local kind=$1 dir err enospc=0 n=0 b0 i0 b1 turn=0 host=0 logs=0 free=0
  b0=$(used_kib); i0=$(used_inodes)
  dir=$(fresh_dir "$WORK_HOME") || return 1
  if [[ $kind == blocks ]]; then
    if ! err=$(as_work dd if=/dev/zero of="$dir/f" bs=1M count=$(( EXP_B / 1048576 + 1 )) status=none 2>&1 >/dev/null); then
      [[ $err == *"$ENOSPC"* ]] && enospc=1
    fi
  else
    while (( n <= EXP_I )); do
      err=$(as_work touch "$dir/i$n" 2>&1) || { [[ $err == *"$ENOSPC"* ]] && enospc=1; break; }; n=$((n+1)); done
  fi
  b1=$(used_kib)
  smoke_ok && turn=1; host_ok && host=1; engine_log_ok && logs=1
  as_work rm -rf -- "$dir" || return 1
  sync -f "$WORK_HOME" || return 1
  (( $(used_kib) <= b0 + 64 && $(used_inodes) <= i0 + 2 )) && free=1
  local ok=0; (( enospc && turn && host && logs && free )) && ok=1
  emit "$2" 1 "$ok" "{\"enospc\":$enospc,\"turn_tunnel_vault\":$turn,\"host_unchanged\":$host,\"engine_logs\":$logs,\"freed\":$free,\"filled_kib\":$(( b1 - b0 )),\"files\":$n}"
}

case_temp(){
  local name=$1 mnt=$2 lb li bytes inodes dir err enospc=0 turn=0
  lb=$(pol TEMP_LIMITS "$mnt" bytes); li=$(pol TEMP_LIMITS "$mnt" inodes)
  read -r bytes inodes < <(in_unit stat -f -c '%b %S %c' "$mnt" | awk '{print $1*$2, $3}') || return 1
  [[ $lb =~ ^[1-9][0-9]{0,8}$ && $li =~ ^[1-9][0-9]{0,4}$ ]] || return 1
  (( bytes > 0 && bytes <= lb && lb <= 134217728 && inodes > 0 && inodes <= li )) || return 1
  [[ $(in_unit stat -f -c %T "$mnt") == tmpfs ]] || return 1
  dir=$(in_unit mktemp -d "$mnt/.box-lab.XXXXXXXX") || return 1
  if ! err=$(in_unit dd if=/dev/zero of="$dir/f" bs=1M count=$(( lb / 1048576 + 1 )) status=none 2>&1 >/dev/null); then
    [[ $err == *"$ENOSPC"* ]] && enospc=1
  fi
  in_unit rm -rf -- "$dir" || return 1
  smoke_ok && turn=1
  local ok=0; (( bytes > 0 && bytes <= lb && inodes > 0 && inodes <= li && enospc && turn )) && ok=1
  emit "$name" 1 "$ok" "{\"bytes_within\":$(( bytes > 0 && bytes <= lb )),\"inodes_within\":$(( inodes > 0 && inodes <= li )),\"enospc\":$enospc,\"turn\":$turn}"
}

case_run_user(){
  local lim bytes=0 bounded=0 inaccessible=0 turn=0
  lim=$(pol RUN_USER_BYTES)
  if in_unit test -w "/run/user/$WUID"; then
    bytes=$(in_unit stat -f -c '%b %S' "/run/user/$WUID" | awk '{print $1*$2}'); (( bytes > 0 && bytes <= lim )) && bounded=1
  elif [[ $? == 1 ]]; then inaccessible=1; else return 1; fi
  smoke_ok && turn=1
  local ok=0; (( (bounded || inaccessible) && turn )) && ok=1
  emit "run-user:bounded-or-inaccessible+turn" 1 "$ok" "{\"bounded\":$bounded,\"inaccessible\":$inaccessible,\"turn\":$turn}"
}

case_journal(){
  local cfg cfgok=1 k v burst tag mark kept=0 dropped=0 cont=0 used limit within=0
  cfg=$(systemd-analyze --no-pager cat-config "systemd/journald@$NS.conf" 2>/dev/null) || cfgok=0
  for k in SystemMaxUse RuntimeMaxUse RateLimitIntervalSec RateLimitBurst; do
    v=$(pol JOURNAL_LIMITS "$k"); grep -qxE "[[:space:]]*$k[[:space:]]*=[[:space:]]*$v[[:space:]]*" <<< "$cfg" || cfgok=0; done
  burst=$(pol JOURNAL_LIMITS RateLimitBurst); tag="box-lab-burst-$RANDOM$RANDOM"; mark="box-lab-mark-$RANDOM$RANDOM"
  [[ $burst =~ ^[1-9][0-9]{0,3}$ ]] && (( burst <= 1000 )) || return 1
  printf '%s\n' "$mark" | systemd-cat --namespace="$NS" -t "$tag-m"; sleep 1
  seq 1 $(( burst + 200 )) | sed "s/^/$tag /" | systemd-cat --namespace="$NS" -t "$tag"; sleep 2
  kept=$(journalctl --namespace="$NS" -q -t "$tag" -o cat 2>/dev/null | grep -c "^$tag ")
  (( kept > 0 && kept <= burst )) && dropped=1
  journalctl --namespace="$NS" -q -t "$tag-m" -o cat 2>/dev/null | grep -qxF "$mark" && cont=1
  used=$(journalctl --namespace="$NS" --disk-usage 2>/dev/null | grep -oE '[0-9.]+[BKMGT]' | head -1)
  limit=$(pol JOURNAL_LIMITS SystemMaxUse)
  python3 -I -S -c 'import sys
u={"B":1,"K":1024,"M":1024**2,"G":1024**3,"T":1024**4}
f=lambda s: float(s[:-1])*u[s[-1]]
sys.exit(0 if 0 < f(sys.argv[1]) <= f(sys.argv[2]) else 1)' "$used" "$limit" && within=1
  local ok=0; (( cfgok && dropped && cont && within )) && ok=1
  emit "journal:bounded+host-logs" 1 "$ok" "{\"config_limits\":$cfgok,\"burst_sent\":$(( burst + 200 )),\"burst_kept\":$kept,\"discarded\":$dropped,\"marker_continuity\":$cont,\"usage_within\":$within}"
}

case_writes(){
  local tried=0 denied=0 allowed=0 p
  for p in / /etc /usr /opt /var /var/lib /var/log /data /srv /root /home "$DATA"; do
    tried=$((tried+1)); in_unit test -w "$p" || { [[ $? == 1 ]] || return 1; denied=$((denied+1)); }; done
  in_unit test -w "$WORK_HOME" && allowed=1
  local ok=0; (( denied == tried && allowed )) && ok=1
  emit "writes:allowlist-only" 1 "$ok" "{\"outside_tried\":$tried,\"outside_denied\":$denied,\"work_home_writable\":$allowed}"
}

case_unmounted(){
  local wd=0 od=0 rm=0
  systemctl stop "$HOST_UNIT" "$WORK_UNIT" || return 1
  umount "$DATA" || return 1
  root_only "$DATA" 755 d && ! as_work test -w "$DATA" && wd=1
  systemctl start "$HOST_UNIT" >/dev/null 2>&1
  [[ $(systemctl show -p ConditionResult --value "$HOST_UNIT") == no && $(systemctl is-active "$HOST_UNIT") != active ]] && od=1
  [[ $(losetup -nO BACK-FILE "$LOOP" | sed 's/[[:space:]]*$//') == "$BACKING" ]] && mount -o "nosuid,nodev" "$LOOP" "$DATA" && rm=1
  systemctl start "$WORK_UNIT" "$HOST_UNIT" >/dev/null 2>&1
  local ok=0; (( wd && od && rm )) && ok=1
  emit "unmounted:write-and-offer-denied" 1 "$ok" "{\"write_denied\":$wd,\"offer_denied\":$od,\"remounted\":$rm}"
}

case_backing(){
  local size alloc reserved=0
  size=$(stat -c %s "$BACKING"); alloc=$(( $(stat -c %b "$BACKING") * $(stat -c %B "$BACKING") ))
  (( alloc >= size )) && reserved=1
  local ok=0; (( reserved && size == EXP_B )) && ok=1
  emit "backing:reserved" 1 "$ok" "{\"reserved\":$reserved,\"size_expected\":$(( size == EXP_B ))}"
}

measure(){ local name=$1; shift; "$@" || emit "$name" 0 0 '{"error":1}'; }
measure "${CASES[0]}" case_fill blocks "${CASES[0]}"
measure "${CASES[1]}" case_fill inodes "${CASES[1]}"
measure "${CASES[2]}" case_temp "${CASES[2]}" /tmp
measure "${CASES[3]}" case_temp "${CASES[3]}" /var/tmp
measure "${CASES[4]}" case_temp "${CASES[4]}" /dev/shm
measure "${CASES[5]}" case_run_user
measure "${CASES[6]}" case_journal
measure "${CASES[7]}" case_writes
measure "${CASES[8]}" case_unmounted
measure "${CASES[9]}" case_backing
