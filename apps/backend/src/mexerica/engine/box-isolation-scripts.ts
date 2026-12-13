import {
  BLOCKS,
  BOX_BUS_CONFIG,
  BOX_ISOLATION_FILES,
  BUS,
  DATA,
  HOST,
  HOST_BUS,
  HOST_HOME,
  HOST_RUN,
  HOST_SLICE,
  HOST_SOCKET,
  HOST_UNIT,
  IMAGE,
  INODES,
  LIMITS,
  PI,
  WORK,
  WORK_HOME,
  WORK_SLICE,
  WORK_UNIT,
} from './box-isolation-policy'

export type BoxIsolationArtifacts = {
  worker: string
  engineHost: string
  piChild: string
}

const UNIT_DIR = '/etc/systemd/system'
const CONFIG_DIR = '/etc/mexerica-box'
const BUS_CONFIG = `${CONFIG_DIR}/bus.conf`
const MARKER = `${CONFIG_DIR}/isolated-image`
const QUOTA_LIMITS = `${String(BLOCKS)} ${String(INODES)}`
const PYTHON_FAIL = '    sys.exit(1)'
const PROTECTED_WRITES = [
  HOST_HOME,
  HOST_RUN,
  IMAGE,
  `${IMAGE}/engine-host`,
  UNIT_DIR,
  `${UNIT_DIR}/${HOST_UNIT}`,
  BUS_CONFIG,
  CONFIG_DIR,
  '/etc',
  '/run/systemd/system',
  '/usr/lib/systemd/system',
  '/etc/sudoers.d',
  '/root',
]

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
  '[[ $(id -u) == 0 && $(cat /proc/1/comm) == systemd ]]',
  'for tool in awk chmod cmp cut dbus-daemon dirname find findmnt flock getent grep install nsenter passwd python3 quotaon readlink setpriv setquota sha256sum sort stat sysctl systemctl useradd wc; do',
  '  command -v "$tool" >/dev/null',
  'done',
  ...immutable,
  `for path in /run /etc /var/lib ${UNIT_DIR} ${DATA} ${IMAGE}; do root_path "$path"; done`,
  '[[ ! -L /run/mexerica-box-isolation.lock ]]',
  'exec 9>/run/mexerica-box-isolation.lock',
  'flock -n 9',
  '[[ $(findmnt -nro FSTYPE --mountpoint /proc) == proc ]]',
  '[[ ,$(findmnt -nro OPTIONS --mountpoint /proc), =~ ,hidepid=(invisible|2), ]]',
  '[[ $(sysctl -n kernel.yama.ptrace_scope) =~ ^[1-3]$ ]]',
  '[[ $(sysctl -n user.max_user_namespaces) == 0 ]]',
  'core_pattern=$(sysctl -n kernel.core_pattern)',
  '[[ -n "$core_pattern" && "$core_pattern" != \\|* ]]',
  '[[ $(stat -fc %T /sys/fs/cgroup) == cgroup2fs ]]',
  'grep -qw memory /sys/fs/cgroup/cgroup.controllers',
  'grep -qw pids /sys/fs/cgroup/cgroup.controllers',
  `[[ $(findmnt -nro FSTYPE --mountpoint ${DATA}) == ext4 ]]`,
  `device=$(findmnt -nro SOURCE --mountpoint ${DATA})`,
  '[[ "$device" == /dev/* && -b "$device" ]]',
  `quotaon -p -u ${DATA} | grep -Eq '^user quota on .* is on$'`,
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
    ] as const
  ).flatMap(([name, hash]) => {
    if (!/^[a-f0-9]{64}$/u.test(hash)) throw new Error('Invalid Box isolation artifact digest')

    return [
      `root_path ${IMAGE}/${name}`,
      `[[ -f ${IMAGE}/${name} && -x ${IMAGE}/${name} ]]`,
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
    `setquota -u ${WORK} 0 ${String(BLOCKS)} 0 ${String(INODES)} ${DATA}`,
    `install -d -m 0700 -o ${WORK} -g ${WORK} ${WORK_HOME}`,
    `install -d -m 0700 -o ${HOST} -g ${HOST} ${HOST_HOME}`,
    `install -d -m 0755 ${CONFIG_DIR}`,
    ...configFiles().flatMap(([file, text]) => [
      `printf '%s\\n' '${text}' > ${file}`,
      `chmod 0644 ${file}`,
    ]),
    `: > ${MARKER}`,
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

const services = [
  'loaded() {',
  '  local fragment dropins reload',
  '  fragment=$(systemctl show -P FragmentPath "$1") || return 1',
  '  dropins=$(systemctl show -P DropInPaths "$1") || return 1',
  '  reload=$(systemctl show -P NeedDaemonReload "$1") || return 1',
  '  [[ "$fragment" == "/etc/systemd/system/$1" && -z "$dropins" && "$reload" == no ]]',
  '}',
  'live_pid() {',
  '  local service=$1 account=$2 slice=$3 pid status uid gid triggers',
  '  systemctl is-active --quiet "$service" || return 1',
  '  triggers=$(systemctl show -P TriggeredBy "$service") || return 1',
  '  [[ -z "$triggers" ]] || return 1',
  '  pid=$(systemctl show -P MainPID "$service") || return 1',
  '  [[ "$pid" =~ ^[1-9][0-9]*$ ]] || return 1',
  '  [[ $(systemctl show -P Slice "$service") == "$slice" ]] || return 1',
  '  [[ -n $(readlink "/proc/$pid/ns/mnt") && $(readlink "/proc/$pid/ns/mnt") != "$(readlink /proc/self/ns/mnt)" ]] || return 1',
  '  [[ $(findmnt --task "$pid" -nro FSTYPE --mountpoint /tmp) == tmpfs ]] || return 1',
  '  [[ ,$(findmnt --task "$pid" -nro OPTIONS --target /etc), == *,ro,* ]] || return 1',
  '  status="/proc/$pid/status"',
  '  uid=$(id -u "$account"); gid=$(id -g "$account")',
  '  awk -v uid="$uid" -v gid="$gid" \'',
  '    /^Uid:/ { u = $2 == uid && $3 == uid && $4 == uid && $5 == uid }',
  '    /^Gid:/ { g = $2 == gid && $3 == gid && $4 == gid && $5 == gid }',
  '    /^Groups:/ { s = NF == 1 || (NF == 2 && $2 == gid) }',
  '    /^NoNewPrivs:/ { n = $2 == 1 }',
  '    /^Cap(Inh|Prm|Eff|Bnd|Amb):/ { if ($2 ~ /^0+$/) caps++ }',
  '    END { exit !(u && g && s && n && caps == 5) }',
  '  \' "$status" || return 1',
  '  grep -Fxq "0::/$slice/$service" "/proc/$pid/cgroup" || return 1',
  '  grep -Eq "^Max core file size[[:space:]]+0[[:space:]]+0[[:space:]]" "/proc/$pid/limits" || return 1',
  '  printf "%s\\n" "$pid"',
  '}',
]

const active = [
  `worker=$(live_pid ${WORK_UNIT} ${WORK} ${WORK_SLICE})`,
  `engine=$(live_pid ${HOST_UNIT} ${HOST} ${HOST_SLICE})`,
  `bus=$(live_pid ${BUS} ${HOST} ${HOST_SLICE})`,
  ...Object.entries(LIMITS).flatMap(([name, cap]) => [
    `[[ $(< /sys/fs/cgroup/${name}/memory.max) == ${String(cap.memory)} ]]`,
    `[[ $(< /sys/fs/cgroup/${name}/pids.max) == ${String(cap.tasks)} ]]`,
    `[[ $(< /sys/fs/cgroup/${name}/memory.swap.max) == 0 ]]`,
  ]),
]

const probe = [
  `[[ ! -L ${HOST_HOME} && $(stat -c '%U:%a' ${HOST_HOME}) == ${HOST}:700 ]]`,
  `[[ ! -L ${WORK_HOME} && $(stat -c '%U:%a' ${WORK_HOME}) == ${WORK}:700 ]]`,
  `[[ ! -L ${HOST_RUN} && $(stat -c '%U:%a' ${HOST_RUN}) == ${HOST}:700 ]]`,
  `[[ -S ${HOST_SOCKET} && ! -L ${HOST_SOCKET} && $(stat -c '%U:%a' ${HOST_SOCKET}) == ${HOST}:600 ]]`,
  `[[ -S ${HOST_BUS} && ! -L ${HOST_BUS} && $(stat -c '%U' ${HOST_BUS}) == ${HOST} ]]`,
  'for proc_file in environ mem cmdline; do',
  '  [[ -f "/proc/$engine/$proc_file" ]]',
  'done',
  `for account in ${WORK} ${PI}; do`,
  '  prefix=()',
  `  if [[ "$account" == ${WORK} ]]; then prefix=(nsenter --target "$worker" --mount --); fi`,
  '  "${prefix[@]}" setpriv --reuid "$account" --regid "$account" --clear-groups \\',
  '    --bounding-set=-all --inh-caps=-all --ambient-caps=-all --no-new-privs \\',
  '    /usr/bin/env -i PATH=/usr/bin:/bin LC_ALL=C /usr/bin/python3 -I -S - "$engine" "$account" 9>&- <<\'BOX_PROBE\'',
  'import errno, os, socket, sys',
  'def deny_access(paths, mode):',
  '    if any(os.access(path, mode) for path in paths):',
  `    ${PYTHON_FAIL}`,
  'deny_access([f"/proc/{sys.argv[1]}/{name}" for name in ("environ", "mem", "cmdline")], os.R_OK)',
  `if sys.argv[2] == "${WORK}":`,
  '    deny_access(["/run/dbus/system_bus_socket", "/run/systemd/private"], os.W_OK)',
  `deny_access(${JSON.stringify(PROTECTED_WRITES)}, os.W_OK)`,
  `deny_access(${JSON.stringify(['/usr/bin/sudo', '/usr/bin/sudoedit', '/usr/bin/pkexec', '/usr/bin/su', '/usr/bin/docker', '/usr/bin/podman'])}, os.X_OK)`,
  `for path in ${JSON.stringify([HOST_SOCKET, HOST_BUS])}:`,
  '    with socket.socket(socket.AF_UNIX) as connection:',
  '        connection.settimeout(1)',
  '        try:',
  '            connection.connect(path)',
  '        except OSError as error:',
  '            if error.errno not in (errno.EACCES, errno.EPERM):',
  `            ${PYTHON_FAIL}`,
  '        else:',
  `        ${PYTHON_FAIL}`,
  'BOX_PROBE',
  'done',
  `[[ "$worker" == "$(live_pid ${WORK_UNIT} ${WORK} ${WORK_SLICE})" ]]`,
  `[[ "$engine" == "$(live_pid ${HOST_UNIT} ${HOST} ${HOST_SLICE})" ]]`,
  `[[ "$bus" == "$(live_pid ${BUS} ${HOST} ${HOST_SLICE})" ]]`,
]

export function proofCommand(artifacts: BoxIsolationArtifacts) {
  return script([
    ...preflight,
    ...artifactChecks(artifacts),
    `root_path ${MARKER}`,
    `[[ -f ${MARKER} ]]`,
    ...configFiles().flatMap(([file, text]) => [
      `root_path ${file}`,
      `[[ -f ${file} ]]`,
      `printf '%s\\n' '${text}' | cmp -s - ${file}`,
    ]),
    ...services,
    ...Object.keys(BOX_ISOLATION_FILES)
      .filter((name) => !name.includes('@'))
      .map((name) => `loaded ${name}`),
    ...quota,
    ...accounts,
    ...active,
    ...probe,
  ])
}
