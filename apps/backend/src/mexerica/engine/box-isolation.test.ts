import { spawnSync } from 'node:child_process'

import { describe, expect, test } from 'bun:test'

import {
  HOST_BUS,
  HOST_SOCKET,
  HOST_UNIT,
  PI_UNIT,
  WORK_UNIT,
  proveBoxIsolation,
  proveBoxUnlocked,
  provisionBoxIsolation,
} from './box-isolation'
import {
  BLOCKED_CALLS,
  BOX_ISOLATION_FILES,
  HOST_SLICE,
  SECRET_SERVICE,
  WORK_SLICE,
} from './box-isolation-policy'
import { proofCommand, provisionCommand } from './box-isolation-scripts'
import { kernelRequirements, secretServiceCheck, unitChecks } from './box-proof-units'

const artifacts = {
  worker: 'a'.repeat(64),
  engineHost: 'b'.repeat(64),
  piChild: 'c'.repeat(64),
  confinement: 'd'.repeat(64),
}
const proof = proofCommand(artifacts)
const provision = provisionCommand(artifacts)

describe('Box isolation integration gate', () => {
  test('checks unlock, process and loop tools before changing the image', () => {
    for (const command of [provision, proof]) {
      const gate = command.split('exec 9>')[0]

      expect(gate).toContain('[[ -x /usr/bin/fuser ]]')
      expect(gate).toMatch(/for tool in .* losetup .* pgrep /u)
    }
  })

  test('the keyring check never attempts to open a locked collection or relaunch a daemon', async () => {
    const commands: string[] = []

    await expect(
      proveBoxUnlocked((command) => {
        commands.push(command)

        return Promise.resolve({ exitCode: 1 })
      }),
    ).rejects.toThrow('Box isolation was not confirmed')
    expect(commands).toHaveLength(1)
    expect(commands[0]).toContain('GetConnectionUnixProcessID')
    expect(commands[0]).toContain('org.freedesktop.Secret.Collection Locked')
    expect(commands[0]).not.toMatch(/--unlock|systemctl start|BOX_PROBE/u)
  })

  test('requires a new image, runs only the trusted provisioner and never accepts a failed command', async () => {
    const commands: string[] = []
    const execute = (command: string) => {
      commands.push(command)

      return Promise.resolve({ exitCode: 23 })
    }

    expect(() => provisionBoxIsolation(execute, { fresh: false, artifacts })).toThrow(
      'Box isolation was not confirmed (provision).',
    )
    expect(commands).toHaveLength(0)
    await expect(provisionBoxIsolation(execute, { fresh: true, artifacts })).rejects.toThrow(
      'Box isolation was not confirmed (provision).',
    )
    expect(commands).toEqual([provision])
  })

  test('fresh proof is mandatory at enrollment and after every disruptive transition', async () => {
    for (const stage of ['enrollment', 'offer', 'restart', 'resume', 'update'] as const) {
      const commands: string[] = []

      await proveBoxIsolation(
        (command) => {
          commands.push(command)

          return Promise.resolve({ exitCode: 0 })
        },
        stage,
        artifacts,
      )
      await expect(
        proveBoxIsolation(() => Promise.resolve({ exitCode: 1 }), stage, artifacts),
      ).rejects.toThrow(`Box isolation was not confirmed (${stage}).`)
      await expect(
        proveBoxIsolation(
          () => Promise.reject(new Error('untrusted transport output')),
          stage,
          artifacts,
        ),
      ).rejects.toThrow(`Box isolation was not confirmed (${stage}).`)
      expect(commands).toEqual([stage === 'offer' ? proofCommand(artifacts, true) : proof])
      expect(commands[0]?.includes('engine-proof.sock')).toBe(stage === 'offer')
    }
  })

  test('artifact digests are validated before there is any infrastructure command', () => {
    const invalid = { ...artifacts, engineHost: "invalid'\nfalse" }

    expect(() => provisionCommand(invalid)).toThrow('Invalid Box isolation artifact digest')
    expect(() => proofCommand(invalid)).toThrow('Invalid Box isolation artifact digest')
  })
})

describe('Box isolation command contract', () => {
  test('both command wrappers and their contained scripts parse without executing them', () => {
    for (const script of [provision, proof]) {
      for (const input of [script, script.split('\n').slice(1, -1).join('\n')]) {
        const parsed = spawnSync('/bin/bash', ['--noprofile', '--norc', '-n'], { input })

        expect(parsed.stderr.toString()).toBe('')
        expect(parsed.status).toBe(0)
      }
    }
    const snippets = [...proof.matchAll(/<<'(BOX_[A-Z_]+)'\n([\s\S]+?)\n\1/gu)]

    expect(new Set(snippets.map(([, name]) => name))).toEqual(
      new Set([
        'BOX_QUOTA',
        'BOX_PROBE',
        'BOX_WRITES_PROBE',
        'BOX_BACKING_PROBE',
        'BOX_VOLUME_RECEIPT',
      ]),
    )
    for (const [, , snippet] of snippets) {
      const parsed = spawnSync(
        '/usr/bin/python3',
        ['-I', '-S', '-c', 'import ast,sys; ast.parse(sys.stdin.read())'],
        {
          input: snippet,
        },
      )

      expect(parsed.stderr.toString()).toBe('')
      expect(parsed.status).toBe(0)
    }
  })

  test('preparation does not start services; identities, paths, quotas and runtime slices are distinct', () => {
    expect(provision).toContain(
      'if getent passwd "$account" || getent group "$account"; then exit 1; fi',
    )
    expect(provision).toContain(
      'useradd --system --no-create-home --home-dir /srv/mexerica-box/mexerica-work',
    )
    expect(provision).toContain('setquota -u mexerica-work 0 4194304 0 262144 /srv/mexerica-box')
    expect(provision).toContain('if command -v quotaon >/dev/null && quotaon')
    expect(provision).toContain('BOX_VOLUME_RECEIPT')
    expect(provision).not.toMatch(/systemctl (start|enable|restart|daemon-reload)/u)
    expect(BOX_ISOLATION_FILES[WORK_UNIT]).toContain('User=mexerica-work')
    expect(BOX_ISOLATION_FILES[WORK_UNIT]).toContain('BindsTo=srv-mexerica\\x2dbox.mount')
    expect(BOX_ISOLATION_FILES[WORK_UNIT]).toContain('After=srv-mexerica\\x2dbox.mount')
    expect(BOX_ISOLATION_FILES[HOST_UNIT]).toContain('ConditionPathIsMountPoint=/srv/mexerica-box')
    expect(BOX_ISOLATION_FILES[WORK_UNIT]).toContain('ConditionPathIsMountPoint=/srv/mexerica-box')
    expect(BOX_ISOLATION_FILES[WORK_UNIT]).toContain('PrivateTmp=yes')
    expect(BOX_ISOLATION_FILES[HOST_UNIT]).toContain('User=mexerica-engine')
    expect(BOX_ISOLATION_FILES[PI_UNIT]).toContain('User=mexerica-pi')
    expect(BOX_ISOLATION_FILES[PI_UNIT]).toContain('PrivateNetwork=yes')
    expect(BOX_ISOLATION_FILES[PI_UNIT]).not.toContain('DBUS_SESSION_BUS_ADDRESS')
    expect(BOX_ISOLATION_FILES[HOST_UNIT]).toContain(
      `DBUS_SESSION_BUS_ADDRESS=unix:path=${HOST_BUS}`,
    )
    expect(BOX_ISOLATION_FILES[HOST_UNIT]).toContain(SECRET_SERVICE)
    expect(BOX_ISOLATION_FILES[SECRET_SERVICE]).toContain(
      'gnome-keyring-daemon --foreground --components=secrets --unlock',
    )
    const keyring = BOX_ISOLATION_FILES[SECRET_SERVICE]

    expect(keyring).toContain('StandardInput=file:/run/mexerica-box-unlock/input')
    expect(keyring).toContain('TimeoutStartSec=12s')
    expect(keyring).toContain('Restart=no')
    expect(keyring).toContain('ExecStopPost=+/usr/bin/rm -f -- /run/mexerica-box-unlock/input')
    expect(keyring).not.toContain('ExecStartPost=')
    expect(BOX_ISOLATION_FILES[WORK_SLICE]).toContain('MemoryMax=3221225472\nTasksMax=512')
    expect(BOX_ISOLATION_FILES[HOST_SLICE]).toContain('MemoryMax=1073741824\nTasksMax=128')
    for (const unit of [WORK_UNIT, HOST_UNIT, PI_UNIT] as const) {
      expect(BOX_ISOLATION_FILES[unit]).toContain('NoNewPrivileges=yes\nCapabilityBoundingSet=')
      expect(BOX_ISOLATION_FILES[unit]).toContain('ExecStart=/usr/bin/env -i ')
      expect(BOX_ISOLATION_FILES[unit]).toContain(`SystemCallFilter=~${BLOCKED_CALLS.join(' ')}`)
      expect(BOX_ISOLATION_FILES[unit]).toContain('ProtectProc=invisible\nProcSubset=pid')
      expect(BOX_ISOLATION_FILES[unit]).toContain('LockPersonality=yes')
      expect(BOX_ISOLATION_FILES[unit]).toContain('RestrictNamespaces=yes')
      expect(BOX_ISOLATION_FILES[unit]).toContain('LimitCORE=0')
    }
  })

  test('the live proof checks policy and synthetic targets without inspecting application processes', () => {
    expect(proof).toContain('hidepid=(invisible|2)')
    expect(proof).not.toContain('kernel.yama.ptrace_scope')
    expect(proof).toContain('user.max_user_namespaces')
    expect(proof).toContain('id -G "$account"')
    expect(proof).toContain('NeedDaemonReload')
    const secretMain = `unit_prop ${SECRET_SERVICE} MainPID`

    expect(proof).toContain(secretMain)
    expect(proof.replaceAll(secretMain, '')).not.toMatch(
      /MainPID|\/proc\/1\/comm|\/proc\/\$pid\/(?:status|limits|cgroup)|nsenter/u,
    )
    expect(proof).toContain('memory.max')
    expect(proof).toContain('memory.min')
    expect(proof).toContain('memory.low')
    expect(proof).toContain('libc.quotactl')
    expect(proof).toContain('fs_blocks * block_bytes <= volume_bytes')
    expect(proof).toContain('nosuid nodev')
    expect(proof).toContain('blockdev --getsize64')
    expect(proof).toContain('BOX_BACKING_PROBE')
    expect(proof).not.toMatch(/(?:^|\s)(?:fallocate|mkfs\.ext4|dd|logger)\b/mu)
    expect(proof).toContain('findmnt -nro TARGET --target /srv/mexerica-box/mexerica-work')
    expect(proof).toContain('GetConnectionUnixUser string:org.freedesktop.secrets')
    expect(proof).toContain('start_fixture mexerica-engine\nstart_fixture mexerica-pi')
    expect(proof).toContain('check.py" inside "$2" "$3"')
    expect(proof).toContain('check.py" outside "${fixture_pids[@]}"')
    expect(proof).toContain('check.py" pi "${fixture_pids[@]}"')
    expect(proof).toContain(`-S ${HOST_SOCKET}`)
    expect(proof).toContain(`-S ${HOST_BUS}`)
    expect(proof).toContain('connection.connect(path)')
    expect(proof).toContain('errno.EACCES, errno.EPERM')
    expect(proof).toContain('os.access(path, requested)')
    expect(proof).not.toMatch(/(?:open|read_bytes|read_text)\(.*\/proc\/(?!self\/mountinfo)/u)
    expect(proof).not.toMatch(/systemctl (start|enable|restart)|setquota -u|useradd --system/u)
  })

  test('the worker probe fails for readable metadata, writable state, runnable escalation tools or reachable sockets', () => {
    const worker = /<<'BOX_PROBE'\n([\s\S]+?)\nBOX_PROBE/u.exec(proof)?.[1]

    expect(worker).toBeDefined()
    const fake = [
      'import errno, sys, types',
      'scenario = sys.argv[1]',
      'mode = "outside" if scenario.startswith("outside-") else ("pi" if scenario.startswith("pi-") else "inside")',
      'sys.argv[1:] = [mode, "42", "43"]',
      'class Policy:',
      '    def prctl(self, request, *_):',
      '        if mode == "outside": return int(scenario == "outside-filter")',
      '        return (0 if scenario == "no-seccomp" else 2) if request == 21 else 1',
      'ctypes = types.ModuleType("ctypes")',
      'ctypes.CDLL = lambda _: Policy()',
      'sys.modules["ctypes"] = ctypes',
      'resource = types.ModuleType("resource")',
      'resource.RLIMIT_CORE = 4',
      'resource.getrlimit = lambda _: (0, 1) if scenario == "core-enabled" else (0, 0)',
      'sys.modules["resource"] = resource',
      'os = types.ModuleType("os")',
      'os.R_OK, os.W_OK, os.X_OK = 4, 2, 1',
      'os.path = types.SimpleNamespace(exists=lambda _: scenario == "full-proc")',
      'def access(path, mode):',
      '    return (path, mode) in {',
      '      "metadata": [("/proc/42/environ", 4)],',
      '      "worker-pi-target": [("/proc/43/mem", 4)],',
      '      "fd-metadata": [("/proc/43/fd", 1)],',
      '      "pi-host": [("/proc/42/mem", 4)],',
      '      "pi-own": [("/proc/43/mem", 4)],',
      '      "state": [("/var/lib/mexerica-engine", 2)],',
      '      "privilege": [("/usr/bin/sudo", 1)],',
      '      "system-bus": [("/run/dbus/system_bus_socket", 2)],',
      '    }.get(scenario, [])',
      'os.access = access',
      'sys.modules["os"] = os',
      'socket = types.ModuleType("socket")',
      'socket.AF_UNIX = 1',
      'class Socket:',
      '    def __enter__(self): return self',
      '    def __exit__(self, *_): pass',
      '    def settimeout(self, _): pass',
      '    def connect(self, path):',
      `        if (scenario, path) in (("socket", "${HOST_SOCKET}"), ("bus", "${HOST_BUS}")): return`,
      '        if scenario in ("inside-hidden", "outside-missing"): raise OSError(errno.ENOENT, "missing")',
      '        raise OSError(errno.EACCES, "denied")',
      'socket.socket = lambda *_: Socket()',
      'sys.modules["socket"] = socket',
    ]

    for (const scenario of [
      'isolated',
      'outside-isolated',
      'outside-filter',
      'no-seccomp',
      'core-enabled',
      'full-proc',
      'metadata',
      'worker-pi-target',
      'fd-metadata',
      'pi-host',
      'pi-own',
      'state',
      'privilege',
      'system-bus',
      'socket',
      'bus',
      'inside-hidden',
      'outside-missing',
    ]) {
      const result = spawnSync('/usr/bin/python3', [
        '-I',
        '-S',
        '-c',
        [...fake, worker].join('\n'),
        scenario,
      ])

      expect(result.stderr.toString()).toBe('')
      expect(result.status, scenario).toBe(
        ['isolated', 'outside-isolated', 'inside-hidden', 'pi-own'].includes(scenario) ? 0 : 1,
      )
    }
  })
})

function checkShell(lines: readonly string[], scenario: string) {
  const result = spawnSync('/bin/bash', ['--noprofile', '--norc', '-s', '--', scenario], {
    input: ['set -euo pipefail', ...lines].join('\n'),
  })

  expect(result.stderr.toString()).toBe('')

  return result.status
}

describe('Box proof prerequisites with dummies', () => {
  test('accepts the expected kernel configuration without Yama and refuses each weak or absent value', () => {
    const fake = [
      'sysctl() {',
      '  case "$2" in',
      '    user.max_user_namespaces) [[ "$1" == -n ]] && echo 0;;',
      '    kernel.perf_event_paranoid) [[ "$scenario" != perf ]] && echo 3 || echo 1;;',
      '    kernel.unprivileged_bpf_disabled) [[ "$scenario" != bpf ]] && echo 2 || echo 0;;',
      '    vm.unprivileged_userfaultfd) [[ "$scenario" != fault ]] && echo 0 || echo 1;;',
      '    fs.suid_dumpable) [[ "$scenario" != dump ]] && echo 0 || echo 2;;',
      '    kernel.core_pattern) [[ "$scenario" != core ]] && echo core || echo "|handler";;',
      '    *) return 1;;',
      '  esac',
      '  [[ "$scenario" != missing || "$2" != vm.unprivileged_userfaultfd ]]',
      '}',
    ]

    for (const scenario of ['isolated', 'perf', 'bpf', 'fault', 'dump', 'core', 'missing']) {
      expect(checkShell(['scenario=$1', ...fake, ...kernelRequirements], scenario), scenario).toBe(
        scenario === 'isolated' ? 0 : 1,
      )
    }
  })

  test('does not accept a unit whose active syscall or privilege policy differs', () => {
    const fake = [
      'systemctl() {',
      '  local value',
      '  case "$4" in',
      `    --property=FragmentPath) echo /etc/systemd/system/${WORK_UNIT};;`,
      '    --property=NeedDaemonReload) echo no;;',
      '    --property=DropInPaths) if [[ "$scenario" == dropin ]]; then echo /fixture.conf; fi;;',
      '    --property=User|--property=Group) echo mexerica-work;;',
      '    --property=Slice) echo mexericawork.slice;;',
      '    --property=NoNewPrivileges|--property=LockPersonality) echo yes;;',
      '    --property=ProtectProc) [[ "$scenario" != proc ]] && echo invisible || echo default;;',
      '    --property=ProcSubset) echo pid;;',
      '    --property=LimitCORE|--property=LimitCORESoft) echo 0;;',
      `    --property=SystemCallFilter) value='${BLOCKED_CALLS.join(' ')}'; if [[ "$scenario" == calls ]]; then value=\${value% userfaultfd}; fi; echo "~$value";;`,
      '    *) :;;',
      '  esac',
      '}',
    ]

    for (const scenario of ['isolated', 'dropin', 'proc', 'calls']) {
      expect(
        checkShell(
          [
            'scenario=$1',
            ...fake,
            ...unitChecks,
            `secure_unit ${WORK_UNIT} mexerica-work ${WORK_SLICE}`,
          ],
          scenario,
        ),
        scenario,
      ).toBe(scenario === 'isolated' ? 0 : 1)
    }
  })

  test('a bus socket alone is insufficient: the Secret Service must answer under the host UID', () => {
    const fake = [
      'id() { echo 42; }',
      'unit_prop() { echo 107; }',
      'pgrep() { echo 107; if [[ $scenario == duplicate ]]; then echo 108; fi; }',
      'setpriv() {',
      '  case "$*" in',
      '    *GetConnectionUnixUser*) [[ $scenario != missing ]] || return 1; if [[ $scenario == foreign ]]; then echo "uint32 43"; else echo "uint32 42"; fi;;',
      '    *GetConnectionUnixProcessID*) if [[ $scenario == wrong-process ]]; then echo "u 108"; else echo "u 107"; fi;;',
      `    *ReadAlias*) if [[ $scenario == no-default ]]; then echo 'o "/"'; else echo 'o "/org/freedesktop/secrets/collection/login"'; fi;;`,
      '    *Properties.Get*|*"Properties Get"*) if [[ $scenario == locked ]]; then echo "v b true"; else echo "v b false"; fi;;',
      '    *) return 1;;',
      '  esac',
      '}',
    ]

    for (const scenario of [
      'isolated',
      'foreign',
      'missing',
      'wrong-process',
      'duplicate',
      'no-default',
      'locked',
    ]) {
      expect(checkShell(['scenario=$1', ...fake, ...secretServiceCheck], scenario), scenario).toBe(
        scenario === 'isolated' ? 0 : 1,
      )
    }
  })

  test('a service started before the loaded hardening file is not accepted', () => {
    const fake = [
      'systemctl() {',
      '  case "$*" in',
      '    *is-active*) return 0;;',
      '    *ExecMainStartTimestamp*) echo launch;;',
      '    *InvocationID*) echo aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa;;',
      '    *) return 1;;',
      '  esac',
      '}',
      'date() {',
      '  if [[ "$1" == -d && "$scenario" != stale ]]; then',
      '    echo 1760000001000000000',
      '  else',
      '    echo 1760000000000000000',
      '  fi',
      '}',
    ]

    for (const scenario of ['isolated', 'stale']) {
      expect(
        checkShell(
          [
            'scenario=$1',
            ...fake,
            ...unitChecks,
            `live_activation ${WORK_UNIT} ${WORK_UNIT} >/dev/null`,
          ],
          scenario,
        ),
      ).toBe(scenario === 'isolated' ? 0 : 1)
    }
  })
})
