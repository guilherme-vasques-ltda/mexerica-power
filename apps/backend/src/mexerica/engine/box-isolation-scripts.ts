import {
  BLOCKS,
  BOX_BUS_CONFIG,
  BOX_ISOLATION_FILES,
  DATA,
  HOST,
  HOST_HOME,
  HOST_RUN,
  IMAGE,
  INODES,
  PI,
  WORK,
  WORK_HOME,
} from './box-isolation-policy'
import { runDenialProbes, socketLayout } from './box-proof-probes'
import { liveRuntimeProof } from './box-proof-runtime'
import {
  loadedStorageLimits,
  noWorkLogin,
  storageLimits,
  volumeLayout,
  volumeReceipt,
  volumeUnderlay,
} from './box-proof-storage'
import { kernelRequirements, secretServiceCheck, unitChecks } from './box-proof-units'

export type BoxIsolationArtifacts = {
  worker: string
  engineHost: string
  piChild: string
  confinement: string
}

const UNIT_DIR = '/etc/systemd/system'
const CONFIG_DIR = '/etc/mexerica-box'
const BUS_CONFIG = `${CONFIG_DIR}/bus.conf`
const MARKER = `${CONFIG_DIR}/isolated-image`
const QUOTA_LIMITS = `${String(BLOCKS)} ${String(INODES)}`
const PYTHON_FAIL = '    sys.exit(1)'

const immutable = [
  'root_path() {',
  '  local path=$1 info',
  '  while [[ "$path" != / ]]; do',
  '    [[ ! -L "$path" ]] || return 1',
  '    info=$(stat -c "%u %a" -- "$path") || return 1',
  '    [[ "$info" == "0 "* ]] && (( (8#${info#* } & 022) == 0 )) || return 1',
  '    path=$(dirname -- "$path")',
  '  done',
  '}',
]

const preflight = [
  '[[ $(id -u) == 0 ]]',
  '[[ -x /usr/bin/fuser ]]',
  'for tool in awk blockdev busctl cat chmod cmp cut date dbus-daemon dbus-send dirname find findmnt flock getconf getent gnome-keyring-daemon grep id install losetup lsblk mktemp mount passwd pgrep python3 rm rmdir setpriv sha256sum sleep sort stat sysctl systemctl systemd-analyze systemd-run timeout uname unshare useradd wc; do',
  '  command -v "$tool" >/dev/null',
  'done',
  '[[ -n $(systemctl --system show --value --property=Version) ]]',
  ...immutable,
  `for path in /run /etc /var/lib ${UNIT_DIR} ${DATA} ${IMAGE}; do root_path "$path"; done`,
  '[[ ! -L /run/mexerica-box-isolation.lock ]]',
  'exec 9>/run/mexerica-box-isolation.lock',
  'flock -n 9',
  '[[ $(findmnt -nro FSTYPE --mountpoint /proc) == proc ]]',
  '[[ ,$(findmnt -nro OPTIONS --mountpoint /proc), =~ ,hidepid=(invisible|2), ]]',
  ...kernelRequirements,
  '[[ $(stat -fc %T /sys/fs/cgroup) == cgroup2fs ]]',
  'grep -qw memory /sys/fs/cgroup/cgroup.controllers',
  'grep -qw pids /sys/fs/cgroup/cgroup.controllers',
  ...volumeLayout,
  ...storageLimits,
  `writable_image=$(find ${IMAGE} \\( ! -uid 0 -o -type l -o -perm /6022 \\) -print -quit)`,
  '[[ -z "$writable_image" ]]',
  'for path in /run/docker.sock /run/containerd/containerd.sock /run/podman/podman.sock; do',
  '  [[ ! -e "$path" && ! -L "$path" ]]',
  'done',
]

function artifactChecks(artifacts: BoxIsolationArtifacts) {
  return (
    [
      ['worker', artifacts.worker],
      ['engine-host', artifacts.engineHost],
      ['pi-child', artifacts.piChild],
      ['box-confinement.node', artifacts.confinement],
    ] as const
  ).flatMap(([name, hash]) => {
    if (!/^[a-f0-9]{64}$/u.test(hash)) throw new Error('Invalid Box isolation artifact digest')

    return [
      `root_path ${IMAGE}/${name}`,
      `[[ -f ${IMAGE}/${name} && ${name === 'box-confinement.node' ? '-r' : '-x'} ${IMAGE}/${name} ]]`,
      `printf '%s\\n' '${hash}  ${IMAGE}/${name}' | sha256sum --strict --status -c -`,
    ]
  })
}

function configFiles() {
  return [
    ...Object.entries(BOX_ISOLATION_FILES).map(([name, text]) => [`${UNIT_DIR}/${name}`, text]),
    [BUS_CONFIG, BOX_BUS_CONFIG],
  ] as [string, string][]
}

function script(lines: string[]) {
  return [
    "/usr/bin/env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C /bin/bash --noprofile --norc <<'MEXERICA_BOX_ISOLATION'",
    'set -euo pipefail',
    'umask 077',
    'exec >/dev/null 2>&1',
    'cd /',
    ...lines,
    'MEXERICA_BOX_ISOLATION',
  ].join('\n')
}

export function provisionCommand(artifacts: BoxIsolationArtifacts) {
  return script([
    ...preflight,
    ...artifactChecks(artifacts),
    ...volumeReceipt(artifacts),
    ...volumeUnderlay,
    `for account in ${WORK} ${HOST} ${PI}; do`,
    '  if getent passwd "$account" || getent group "$account"; then exit 1; fi',
    'done',
    `for path in ${WORK_HOME} ${HOST_HOME} ${HOST_RUN} ${CONFIG_DIR} ${Object.keys(
      BOX_ISOLATION_FILES,
    )
      .map((name) => `${UNIT_DIR}/${name}`)
      .join(' ')}; do`,
    '  [[ ! -e "$path" && ! -L "$path" ]]',
    'done',
    `useradd --system --no-create-home --home-dir ${WORK_HOME} --user-group --shell /usr/sbin/nologin ${WORK}`,
    `useradd --system --no-create-home --home-dir ${HOST_HOME} --user-group --shell /usr/sbin/nologin ${HOST}`,
    `useradd --system --no-create-home --home-dir /nonexistent --user-group --shell /usr/sbin/nologin ${PI}`,
    `install -d -m 0700 -o ${WORK} -g ${WORK} ${WORK_HOME}`,
    ...extraQuota(true),
    `install -d -m 0700 -o ${HOST} -g ${HOST} ${HOST_HOME}`,
    `install -d -m 0755 ${CONFIG_DIR}`,
    ...configFiles().flatMap(([file, text]) => [
      `printf '%s\\n' '${text}' > ${file}`,
      `chmod 0644 ${file}`,
    ]),
    `printf '%s\\n' "$volume_uuid" > ${MARKER}`,
  ])
}

const quota = [
  `python3 -I -S - "$device" "$(id -u ${WORK})" ${QUOTA_LIMITS} <<'BOX_QUOTA'`,
  'import ctypes as c, os, sys',
  'class Quota(c.Structure):',
  '    _fields_ = [(key, c.c_uint64) for key in ("bhard", "bsoft", "space", "ihard", "isoft", "inodes", "btime", "itime")] + [("valid", c.c_uint32)]',
  'device, uid, blocks, inodes = sys.argv[1:]',
  'result = Quota()',
  'libc = c.CDLL(None)',
  'if libc.quotactl(c.c_int(0x80000700), os.fsencode(device), int(uid), c.byref(result)) != 0:',
  PYTHON_FAIL,
  'if result.valid & 5 != 5 or result.bhard != int(blocks) or result.ihard != int(inodes):',
  PYTHON_FAIL,
  'BOX_QUOTA',
]

function extraQuota(set: boolean) {
  return [
    `if command -v quotaon >/dev/null && quotaon -p -u ${DATA} | grep -Eq '^user quota on .* is on$'; then`,
    ...(set ? [`  setquota -u ${WORK} 0 ${String(BLOCKS)} 0 ${String(INODES)} ${DATA}`] : []),
    ...quota,
    'fi',
  ]
}

const accounts = [
  `for account in ${WORK} ${HOST} ${PI}; do`,
  '  uid=$(id -u "$account")',
  '  gid=$(id -g "$account")',
  '  [[ "$uid" != 0 && "$gid" != 0 && $(id -G "$account") == "$gid" ]]',
  '  [[ $(getent group "$gid" | cut -d: -f1) == "$account" ]]',
  '  [[ $(getent passwd "$account" | cut -d: -f7) == /usr/sbin/nologin ]]',
  '  [[ $(passwd -S "$account" | cut -d" " -f2) == L ]]',
  'done',
  `[[ $(printf '%s\\n' "$(id -u ${WORK})" "$(id -u ${HOST})" "$(id -u ${PI})" | sort -u | wc -l) == 3 ]]`,
]

export function unlockedCommand() {
  return script([...unitChecks, ...secretServiceCheck])
}

export function proofCommand(artifacts: BoxIsolationArtifacts, live = false) {
  return script([
    ...preflight,
    ...artifactChecks(artifacts),
    ...volumeReceipt(artifacts),
    ...volumeUnderlay,
    `root_path ${MARKER}`,
    `[[ -f ${MARKER} ]]`,
    `printf '%s\\n' "$volume_uuid" | cmp -s - ${MARKER}`,
    `[[ $(findmnt -nro TARGET --target ${WORK_HOME}) == ${DATA} ]]`,
    ...configFiles().flatMap(([file, text]) => [
      `root_path ${file}`,
      `[[ -f ${file} ]]`,
      `printf '%s\\n' '${text}' | cmp -s - ${file}`,
    ]),
    ...unitChecks,
    ...extraQuota(false),
    ...accounts,
    ...noWorkLogin,
    ...loadedStorageLimits,
    'live_before=$(live_checks)',
    ...socketLayout,
    ...secretServiceCheck,
    ...runDenialProbes,
    ...(live ? liveRuntimeProof : []),
    ...volumeLayout,
    `printf '%s\\n' "$volume_uuid" | cmp -s - ${MARKER}`,
    ...volumeReceipt(artifacts),
    'live_after=$(live_checks)',
    '[[ "$live_before" == "$live_after" ]]',
    ...socketLayout,
    ...secretServiceCheck,
  ])
}
