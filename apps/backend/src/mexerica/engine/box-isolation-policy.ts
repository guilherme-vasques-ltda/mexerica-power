export const WORK = 'mexerica-work'
export const HOST = 'mexerica-engine'
export const PI = 'mexerica-pi'
export const IMAGE = '/opt/mexerica-box'
export const DATA = '/srv/mexerica-box'
const workMount = 'srv-mexerica\\x2dbox.mount'

export const WORK_HOME = `${DATA}/${WORK}`
export const HOST_HOME = `/var/lib/${HOST}`
export const HOST_RUN = '/run/mexerica-host'
export const HOST_SOCKET = `${HOST_RUN}/engine.sock`
export const HOST_BUS = `${HOST_RUN}/bus`
export const WORK_SLICE = 'mexericawork.slice'
export const HOST_SLICE = 'mexericahost.slice'
export const BUS = 'mexerica-box-bus.service'
export const SECRET_SERVICE = 'mexerica-box-secrets.service'
export const UNLOCK_DIR = '/run/mexerica-box-unlock'
export const UNLOCK_FIFO = `${UNLOCK_DIR}/input`
export const WORK_UNIT = 'mexerica-box-work.service'
export const HOST_UNIT = 'mexerica-box-engine.service'
export const PI_UNIT = 'mexerica-box-pi@.service'
export const BLOCKS = 4 * 1024 * 1024
export const INODES = 262_144
const MiB = 1024 ** 2

export const TEMP_LIMITS = {
  '/tmp': { bytes: 128 * MiB, inodes: 32_768 },
  '/var/tmp': { bytes: 64 * MiB, inodes: 16_384 },
  '/dev/shm': { bytes: 64 * MiB, inodes: 16_384 },
} as const
export const RUNTIME_BYTES = 64 * MiB
export const IPC_BYTES = 64 * MiB
export const HOST_RESERVE = 512 * MiB
export const SYSTEM_RESERVE = 512 * MiB
export const WORK_OOM = 500
export const HOST_OOM = -500
export const JOURNAL_NAMESPACE = 'mexerica-engine'

export const JOURNAL_LIMITS = {
  Storage: 'persistent',
  SystemMaxUse: '128M',
  RuntimeMaxUse: '32M',
  SystemMaxFileSize: '16M',
  RuntimeMaxFileSize: '4M',
  RateLimitIntervalSec: '30s',
  RateLimitBurst: '1000',
} as const

export const LOGIND_LIMITS = {
  RuntimeDirectorySize: '64M',
  RuntimeDirectoryInodesMax: '16384',
} as const

const temporaryMounts = Object.entries(TEMP_LIMITS)
  .map(
    ([path, cap]) =>
      `${path}:size=${String(cap.bytes)},nr_inodes=${String(cap.inodes)},nosuid,nodev`,
  )
  .join(' ')

export const WORK_WRITES = [
  'PrivateTmp=yes',
  'PrivateIPC=yes',
  'LimitMSGQUEUE=0',
  `TemporaryFileSystem=${temporaryMounts}`,
  `ReadWritePaths=${WORK_HOME}`,
  `InaccessiblePaths=-${HOST_HOME} -${HOST_RUN} -/run/dbus -/run/user -/run/systemd/journal -/run/docker.sock -/run/podman -/run/containerd -/dev/mqueue -/var/spool -/var/mail -/var/crash -/var/lib/systemd/coredump`,
] as const

export const LIMITS = {
  [WORK_SLICE]: { memory: 3 * 1024 ** 3, tasks: 512 },
  [HOST_SLICE]: { memory: 1024 ** 3, tasks: 128 },
} as const

export const BLOCKED_CALLS = [
  'ptrace',
  'process_vm_readv',
  'process_vm_writev',
  'pidfd_getfd',
  'process_madvise',
  'kcmp',
  'perf_event_open',
  'bpf',
  'userfaultfd',
] as const

export const PROCESS_HARDENING = [
  'NoNewPrivileges=yes',
  'CapabilityBoundingSet=',
  'AmbientCapabilities=',
  'RestrictNamespaces=yes',
  'LockPersonality=yes',
  'ProtectProc=invisible',
  'ProcSubset=pid',
  'LimitCORE=0',
  `SystemCallFilter=~${BLOCKED_CALLS.join(' ')}`,
  'SystemCallArchitectures=native',
  'SystemCallErrorNumber=EPERM',
] as const

export const SERVICE_HARDENING = [
  ...PROCESS_HARDENING,
  'RestrictSUIDSGID=yes',
  'ProtectSystem=strict',
  'ProtectKernelTunables=yes',
  'ProtectKernelModules=yes',
  'ProtectControlGroups=yes',
  'PrivateDevices=yes',
  'ProtectHome=yes',
  'UMask=0077',
]

const privateTemps = `TemporaryFileSystem=${temporaryMounts}`
const blockSystemSockets =
  'InaccessiblePaths=-/run/dbus -/run/user -/run/docker.sock -/run/podman -/run/containerd'

function service(user: string, slice: string, command: string, extra: string[]) {
  return [
    '[Service]',
    `User=${user}`,
    `Group=${user}`,
    `Slice=${slice}`,
    ...SERVICE_HARDENING,
    ...extra,
    `ExecStart=/usr/bin/env -i PATH=/usr/bin:/bin LANG=C TMPDIR=/tmp ${command}`,
  ].join('\n')
}

const slice = ({ memory, tasks }: { memory: number; tasks: number }, reserve = 0) =>
  `[Slice]\nMemoryMax=${String(memory)}\nTasksMax=${String(tasks)}\nMemorySwapMax=0\nMemoryMin=${String(reserve)}\nMemoryLow=${String(reserve)}`

export const BOX_ISOLATION_FILES = {
  [WORK_SLICE]: slice(LIMITS[WORK_SLICE]),
  [HOST_SLICE]: slice(LIMITS[HOST_SLICE], HOST_RESERVE),
  [WORK_UNIT]: [
    '[Unit]',
    `BindsTo=${workMount}`,
    `After=${workMount}`,
    `ConditionPathIsMountPoint=${DATA}`,
    service(WORK, WORK_SLICE, `HOME=${WORK_HOME} ${IMAGE}/worker`, [
      ...WORK_WRITES,
      `WorkingDirectory=${WORK_HOME}`,
      `OOMScoreAdjust=${String(WORK_OOM)}`,
      'LogRateLimitIntervalSec=30s',
      'LogRateLimitBurst=500',
    ]),
  ].join('\n'),
  [BUS]: service(
    HOST,
    HOST_SLICE,
    `HOME=${HOST_HOME} /usr/bin/dbus-daemon --nofork --config-file=/etc/mexerica-box/bus.conf`,
    [
      privateTemps,
      blockSystemSockets,
      'RuntimeDirectory=mexerica-host',
      'RuntimeDirectoryMode=0700',
      `ExecStartPost=/usr/bin/timeout 5 /bin/sh -c "until test -S ${HOST_BUS}; do sleep 0.05; done"`,
    ],
  ),
  [SECRET_SERVICE]: [
    '[Unit]',
    `Requires=${BUS}`,
    `After=${BUS}`,
    service(
      HOST,
      HOST_SLICE,
      `HOME=${HOST_HOME} XDG_RUNTIME_DIR=${HOST_RUN} DBUS_SESSION_BUS_ADDRESS=unix:path=${HOST_BUS} /usr/bin/gnome-keyring-daemon --foreground --components=secrets --unlock`,
      [
        privateTemps,
        blockSystemSockets,
        `ReadWritePaths=${HOST_HOME} ${HOST_RUN}`,
        'Type=exec',
        'TimeoutStartSec=12s',
        'Restart=no',
        `StandardInput=file:${UNLOCK_FIFO}`,
        `ExecStopPost=+/usr/bin/rm -f -- ${UNLOCK_FIFO}`,
        `ExecStopPost=-+/usr/bin/rmdir -- ${UNLOCK_DIR}`,
        'StandardOutput=null',
        'StandardError=null',
      ],
    ),
  ].join('\n'),
  [HOST_UNIT]: [
    '[Unit]',
    `ConditionPathIsMountPoint=${DATA}`,
    `Requires=${BUS} ${SECRET_SERVICE}`,
    `After=${BUS} ${SECRET_SERVICE}`,
    service(
      HOST,
      HOST_SLICE,
      `HOME=${HOST_HOME} XDG_RUNTIME_DIR=${HOST_RUN} DBUS_SESSION_BUS_ADDRESS=unix:path=${HOST_BUS} ${IMAGE}/engine-host`,
      [
        privateTemps,
        blockSystemSockets,
        `WorkingDirectory=${HOST_HOME}`,
        `ReadWritePaths=${HOST_HOME} ${HOST_RUN}`,
        `ExecStartPost=/usr/bin/timeout 10 /bin/sh -c "until test -S ${HOST_SOCKET}; do sleep 0.05; done"`,
        `OOMScoreAdjust=${String(HOST_OOM)}`,
        `LogNamespace=${JOURNAL_NAMESPACE}`,
      ],
    ),
  ].join('\n'),
  [PI_UNIT]: service(PI, WORK_SLICE, `HOME=/nonexistent ${IMAGE}/pi-child %i`, [
    privateTemps,
    blockSystemSockets,
    `InaccessiblePaths=-${HOST_HOME} -${HOST_RUN} -${WORK_HOME}`,
    'PrivateIPC=yes',
    'LimitMSGQUEUE=0',
    `OOMScoreAdjust=${String(WORK_OOM)}`,
    'LogRateLimitIntervalSec=30s',
    'LogRateLimitBurst=500',
    'PrivateNetwork=yes',
    'RestrictAddressFamilies=AF_UNIX',
  ]),
} as const

export const BOX_BUS_CONFIG = [
  '<busconfig>',
  '  <type>session</type>',
  `  <listen>unix:path=${HOST_BUS}</listen>`,
  '  <auth>EXTERNAL</auth>',
  '  <policy context="default"><deny user="*"/></policy>',
  `  <policy context="default"><allow user="${HOST}"/></policy>`,
  `  <policy user="${HOST}">`,
  '    <allow send_destination="*"/>',
  '    <allow receive_sender="*"/>',
  '    <allow own="*"/>',
  '  </policy>',
  '</busconfig>',
].join('\n')
