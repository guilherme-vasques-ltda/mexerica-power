import { spawnSync } from 'node:child_process'

import { describe, expect, test } from 'bun:test'

import {
  HOST_BUS,
  HOST_SOCKET,
  HOST_UNIT,
  PI_UNIT,
  WORK_UNIT,
  proveBoxIsolation,
  provisionBoxIsolation,
} from './box-isolation'
import { BOX_ISOLATION_FILES, HOST_SLICE, WORK_SLICE } from './box-isolation-policy'
import { proofCommand, provisionCommand } from './box-isolation-scripts'

const artifacts = {
  worker: 'a'.repeat(64),
  engineHost: 'b'.repeat(64),
  piChild: 'c'.repeat(64),
}
const proof = proofCommand(artifacts)
const provision = provisionCommand(artifacts)

describe('Box isolation integration gate', () => {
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
    for (const stage of ['enrollment', 'restart', 'resume', 'update'] as const) {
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
      expect(commands).toEqual([proof])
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
    const snippets = [...proof.matchAll(/<<'(BOX_QUOTA|BOX_PROBE)'\n([\s\S]+?)\n\1/gu)]

    expect(snippets).toHaveLength(2)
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
    expect(provision).toContain('useradd --system --no-create-home --home-dir /data/mexerica-work')
    expect(provision).toContain('setquota -u mexerica-work 0 4194304 0 262144 /data')
    expect(provision).not.toMatch(/systemctl (start|enable|restart|daemon-reload)/u)
    expect(BOX_ISOLATION_FILES[WORK_UNIT]).toContain('User=mexerica-work')
    expect(BOX_ISOLATION_FILES[HOST_UNIT]).toContain('User=mexerica-engine')
    expect(BOX_ISOLATION_FILES[PI_UNIT]).toContain('User=mexerica-pi')
    expect(BOX_ISOLATION_FILES[PI_UNIT]).toContain('PrivateNetwork=yes')
    expect(BOX_ISOLATION_FILES[PI_UNIT]).not.toContain('DBUS_SESSION_BUS_ADDRESS')
    expect(BOX_ISOLATION_FILES[HOST_UNIT]).toContain(
      `DBUS_SESSION_BUS_ADDRESS=unix:path=${HOST_BUS}`,
    )
    expect(BOX_ISOLATION_FILES[WORK_SLICE]).toContain('MemoryMax=3221225472\nTasksMax=512')
    expect(BOX_ISOLATION_FILES[HOST_SLICE]).toContain('MemoryMax=1073741824\nTasksMax=128')
    for (const unit of [WORK_UNIT, HOST_UNIT, PI_UNIT] as const) {
      expect(BOX_ISOLATION_FILES[unit]).toContain('NoNewPrivileges=yes\nCapabilityBoundingSet=')
      expect(BOX_ISOLATION_FILES[unit]).toContain('ExecStart=/usr/bin/env -i ')
    }
  })

  test('the live proof checks barriers without opening proc files or protected data', () => {
    expect(proof).toContain('hidepid=(invisible|2)')
    expect(proof).toContain('kernel.yama.ptrace_scope')
    expect(proof).toContain('user.max_user_namespaces')
    expect(proof).toContain('id -G "$account"')
    expect(proof).toContain('NeedDaemonReload')
    expect(proof).toContain('"/proc/$pid/cgroup"')
    expect(proof).toContain('memory.max')
    expect(proof).toContain('libc.quotactl')
    expect(proof).toContain(`-S ${HOST_SOCKET}`)
    expect(proof).toContain(`-S ${HOST_BUS}`)
    expect(proof).toContain('connection.connect(path)')
    expect(proof).toContain('errno.EACCES, errno.EPERM')
    expect(proof).toContain('os.access(path, mode)')
    expect(proof).not.toMatch(/(?:open|read_bytes|read_text)\(/u)
    expect(proof).not.toMatch(/systemctl (start|enable|restart)|setquota -u|useradd --system/u)
  })

  test('the worker probe fails for readable metadata, writable state, runnable escalation tools or reachable sockets', () => {
    const worker = /<<'BOX_PROBE'\n([\s\S]+?)\nBOX_PROBE/u.exec(proof)?.[1]

    expect(worker).toBeDefined()
    const fake = [
      'import errno, sys, types',
      'scenario = sys.argv[1]',
      'sys.argv[1] = "42"',
      'sys.argv.append("mexerica-work")',
      'os = types.ModuleType("os")',
      'os.R_OK, os.W_OK, os.X_OK = 4, 2, 1',
      'def access(path, mode):',
      '    return (path, mode) in {',
      '      "metadata": [("/proc/42/environ", 4)],',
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
      '        if scenario == "missing": raise OSError(errno.ENOENT, "missing")',
      '        raise OSError(errno.EACCES, "denied")',
      'socket.socket = lambda *_: Socket()',
      'sys.modules["socket"] = socket',
    ]

    for (const scenario of [
      'isolated',
      'metadata',
      'state',
      'privilege',
      'system-bus',
      'socket',
      'bus',
      'missing',
    ]) {
      const result = spawnSync('/usr/bin/python3', [
        '-I',
        '-S',
        '-c',
        [...fake, worker].join('\n'),
        scenario,
      ])

      expect(result.stderr.toString()).toBe('')
      expect(result.status, scenario).toBe(scenario === 'isolated' ? 0 : 1)
    }
  })
})
