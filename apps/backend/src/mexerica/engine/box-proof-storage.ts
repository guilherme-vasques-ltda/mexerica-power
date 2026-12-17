import { createHash } from 'node:crypto'

import {
  BLOCKS,
  BOX_ISOLATION_FILES,
  DATA,
  IMAGE,
  INODES,
  IPC_BYTES,
  JOURNAL_LIMITS,
  JOURNAL_NAMESPACE,
  LIMITS,
  LOGIND_LIMITS,
  RUNTIME_BYTES,
  SYSTEM_RESERVE,
  TEMP_LIMITS,
  WORK,
  WORK_HOME,
  WORK_SLICE,
  HOST_SLICE,
} from './box-isolation-policy'
import { backingLayout } from './box-proof-backing'
import { runDenialProbes } from './box-proof-probes'

const RECEIPT = `${IMAGE}/volume-proof.json`
const HEADROOM =
  LIMITS[WORK_SLICE].memory +
  LIMITS[HOST_SLICE].memory +
  SYSTEM_RESERVE +
  RUNTIME_BYTES +
  IPC_BYTES +
  Object.values(TEMP_LIMITS).reduce((sum, cap) => sum + cap.bytes, 0)

export const LAB_PHASES = [
  'initial',
  'restart',
  'paused-resume',
  'auto-paused-resume',
  'update',
] as const
export const LAB_CHECKS = [
  'blocks:enospc+turn+tunnel+vault+system+logs+free',
  'inodes:enospc+turn+tunnel+vault+system+logs+free',
  'tmp:bounded+turn',
  'var-tmp:bounded+turn',
  'shm:bounded+turn',
  'run-user:bounded-or-inaccessible+turn',
  'journal:bounded+host-logs',
  'writes:allowlist-only',
  'unmounted:write-and-offer-denied',
  'backing:reserved',
] as const
export const volumeLayout = [
  `layout=$(findmnt --kernel --mountpoint ${DATA} --noheadings --raw --output TARGET,SOURCE,MAJ:MIN,FSTYPE,FSROOT,VFS-OPTIONS)`,
  '[[ "$layout" != *$\'\\n\'* ]]',
  'read -r mount_target device major_minor filesystem fsroot options extra <<< "$layout"',
  `[[ "$mount_target" == ${DATA} && "$filesystem" == ext4 && "$fsroot" == / && -z "$extra" ]]`,
  '[[ "$device" == /dev/* && -b "$device" && "$major_minor" =~ ^[0-9]+:[0-9]+$ ]]',
  'for option in rw nosuid nodev; do [[ ",$options," == *",$option,"* ]]; done',
  'layout_all=$(findmnt --kernel --raw --noheadings --output TARGET,MAJ:MIN)',
  `awk -v volume="${DATA}" -v id="$major_minor" 'NF != 2 || ($2 == id && $1 != volume) || index($1, volume "/") == 1 { bad=1 } $1 == volume { seen++ } END { exit (bad || seen != 1) }' <<< "$layout_all"`,
  'device_type=$(lsblk --nodeps --noheadings --raw --output TYPE "$device")',
  'volume_uuid=$(lsblk --nodeps --noheadings --raw --output UUID "$device")',
  '[[ "$volume_uuid" =~ ^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$ ]]',
  'volume_bytes=$(blockdev --getsize64 "$device")',
  `fs_counts=$(stat -f -c '%S %b %c' ${DATA})`,
  'read -r block_bytes fs_blocks fs_inodes extra <<< "$fs_counts"',
  'for number in "$volume_bytes" "$block_bytes" "$fs_blocks" "$fs_inodes"; do',
  '  [[ "$number" =~ ^[1-9][0-9]{0,9}$ ]]',
  'done',
  '[[ -z "$extra" ]]',
  `(( volume_bytes <= ${String(BLOCKS * 1024)} && block_bytes <= 65536 && fs_blocks * block_bytes <= volume_bytes && fs_inodes <= ${String(INODES)} ))`,
  ...backingLayout,
]

export const volumeUnderlay = [
  'underlay=$(mktemp -d /run/mexerica-underlay.XXXXXXXX)',
  'trap \'rmdir -- "$underlay"\' EXIT',
  `unshare --mount --propagation private /bin/bash -euc '
    mount --bind / "$1"
    mount -o remount,bind,ro "$1"
    [[ -d "$1${DATA}" && ! -L "$1${DATA}" ]]
    [[ $(stat -c "%u:%a" "$1${DATA}") == 0:755 ]]
    [[ ! -e "$1${WORK_HOME}" && ! -L "$1${WORK_HOME}" ]]
  ' -- "$underlay"`,
  'rmdir -- "$underlay"',
  'trap - EXIT',
]

const MANAGER_CONFIGS = [
  ['systemd/journald.conf', 'Journal', JOURNAL_LIMITS, 'systemd-journald.service'],
  [
    `systemd/journald@${JOURNAL_NAMESPACE}.conf`,
    'Journal',
    JOURNAL_LIMITS,
    `systemd-journald@${JOURNAL_NAMESPACE}.service`,
  ],
  ['systemd/logind.conf', 'Login', LOGIND_LIMITS, 'systemd-logind.service'],
] as const

function managerLimits(config: string, section: string, limits: Record<string, string>) {
  return [
    `settings=$(systemd-analyze --no-pager cat-config '${config}')`,
    ...Object.entries(limits).map(
      ([key, value]) =>
        `[[ $(awk -F= -v section='[${section}]' -v key='${key}' '/^[[:space:]]*\\[/ { gsub(/[[:space:]]/, ""); active=($0 == section) } active && NF == 2 { gsub(/[[:space:]]/, "", $1); if ($1 == key) { gsub(/[[:space:]]/, "", $2); value=$2 } } END { print value }' <<< "$settings") == '${value}' ]]`,
    ),
  ]
}

export const storageLimits = [
  "ram_kib=$(awk '/^MemTotal:/ { print $2 }' /proc/meminfo)",
  '[[ "$ram_kib" =~ ^[1-9][0-9]{0,11}$ ]]',
  `(( ram_kib * 1024 >= ${String(HEADROOM)} ))`,
  'page_bytes=$(getconf PAGESIZE)',
  '[[ "$page_bytes" =~ ^[1-9][0-9]{0,5}$ ]]',
  'shm_max=$(sysctl -n kernel.shmmax)',
  'shm_pages=$(sysctl -n kernel.shmall)',
  'for number in "$shm_max" "$shm_pages"; do [[ "$number" =~ ^[1-9][0-9]{0,8}$ ]]; done',
  `(( shm_max <= ${String(IPC_BYTES)} && shm_pages * page_bytes <= ${String(IPC_BYTES)} ))`,
  'for bound in queues_max:64 msg_max:10 msgsize_max:8192; do',
  '  limit=$(sysctl -n "fs.mqueue.${bound%:*}")',
  '  [[ "$limit" =~ ^[1-9][0-9]{0,5}$ ]] && (( limit <= ${bound#*:} ))',
  'done',
  ...MANAGER_CONFIGS.flatMap(([file, section, settings]) => managerLimits(file, section, settings)),
  'for service in cron.service crond.service atd.service postfix.service exim4.service sendmail.service; do',
  '  loaded_state=$(systemctl --system show --value --property=LoadState "$service")',
  '  [[ "$loaded_state" == masked || "$loaded_state" == not-found ]]',
  '  running_state=$(systemctl --system show --value --property=ActiveState "$service")',
  '  [[ "$running_state" == inactive || "$running_state" == failed ]]',
  'done',
]

export const loadedStorageLimits = [
  'policy_started() {',
  '  local daemon=$1 settings=$2 started sources path updated',
  '  systemctl --system is-active --quiet "$daemon" || return 1',
  '  started=$(systemctl --system --timestamp=us show --value --property=ExecMainStartTimestamp "$daemon") || return 1',
  '  [[ -n "$started" && "$started" != n/a ]] || return 1',
  '  started=$(date -d "$started" +%s%N) || return 1',
  '  [[ "$started" =~ ^[0-9]{19}$ ]] || return 1',
  '  sources=$(awk \'/^# \\/(etc|run|usr\\/lib|usr\\/local\\/lib)\\/systemd\\/[^[:space:]]+\\.conf$/ { print $2 }\' <<< "$settings") || return 1',
  '  [[ -n "$sources" ]] || return 1',
  '  while read -r path; do',
  '    root_path "$path" || return 1',
  '    updated=$(date -r "$path" +%s%N) || return 1',
  '    [[ "$updated" =~ ^[0-9]{19}$ ]] && (( started > updated )) || return 1',
  '  done <<< "$sources"',
  '}',
  ...MANAGER_CONFIGS.flatMap(([file, section, limits, daemon]) => [
    ...managerLimits(file, section, limits),
    `policy_started ${daemon} "$settings"`,
  ]),
]

export const noWorkLogin = [
  `work_uid=$(id -u ${WORK})`,
  `for location in /var/lib/systemd/linger/${WORK} /run/user/$work_uid /var/spool/cron/${WORK} /var/spool/cron/crontabs/${WORK} /var/mail/${WORK}; do`,
  '  [[ ! -e "$location" && ! -L "$location" ]]',
  'done',
  'user_state=$(systemctl --system show --value --property=ActiveState "user@$work_uid.service")',
  '[[ "$user_state" == inactive ]]',
]

export const VOLUME_POLICY = createHash('sha256')
  .update(
    JSON.stringify([
      BOX_ISOLATION_FILES,
      volumeLayout,
      volumeUnderlay,
      storageLimits,
      loadedStorageLimits,
      noWorkLogin,
      runDenialProbes,
      LAB_PHASES,
      LAB_CHECKS,
    ]),
  )
  .digest('hex')

export function volumeReceipt({
  worker,
  engineHost,
  piChild,
  confinement,
}: {
  worker: string
  engineHost: string
  piChild: string
  confinement: string
}) {
  return [
    `root_path ${RECEIPT}`,
    `[[ -f ${RECEIPT} && $(stat -c %s ${RECEIPT}) -le 32768 ]]`,
    `python3 -I -S - ${RECEIPT} '${VOLUME_POLICY}' '${worker}' '${engineHost}' '${piChild}' '${confinement}' "$volume_bytes" "$block_bytes" "$fs_blocks" "$fs_inodes" "$backing_kind" "$(uname -r)" <<'BOX_VOLUME_RECEIPT'`,
    'import json, sys',
    'path, policy, worker, host, pi, guard, size, block, total, inodes, backing, kernel = sys.argv[1:]',
    'with open(path, encoding="utf-8") as receipt:',
    '    actual = json.load(receipt)',
    'expected = {',
    '    "version": 1, "cleanImage": True, "policy": policy, "kernel": kernel,',
    '    "artifacts": {"worker": worker, "engineHost": host, "piChild": pi, "confinement": guard},',
    '    "volume": {"bytes": int(size), "blockBytes": int(block), "blocks": int(total), "inodes": int(inodes), "backing": backing},',
    `    "results": {phase: {case: True for case in ${JSON.stringify(LAB_CHECKS)}} for phase in ${JSON.stringify(LAB_PHASES)}},`,
    '}',
    'sys.exit(0 if json.dumps(actual, sort_keys=True) == json.dumps(expected, sort_keys=True) else 1)',
    'BOX_VOLUME_RECEIPT',
  ]
}
