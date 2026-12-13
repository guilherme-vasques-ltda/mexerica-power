import { spawnSync } from 'node:child_process'

import { expect, test } from 'bun:test'

import { reservedExtentProbe } from './box-proof-backing'
import { writePolicyProbe } from './box-proof-probes'
import { LAB_CHECKS, LAB_PHASES, VOLUME_POLICY, volumeReceipt } from './box-proof-storage'

function python(lines: string[], scenario: string, ...args: string[]) {
  return spawnSync('/usr/bin/python3', ['-I', '-S', '-c', lines.join('\n'), scenario, ...args])
}

test('only a complete clean-image receipt for the current policy, artifacts and volume is accepted', () => {
  const artifacts = {
    worker: 'a'.repeat(64),
    engineHost: 'b'.repeat(64),
    piChild: 'c'.repeat(64),
    confinement: 'd'.repeat(64),
  }
  const data = {
    version: 1,
    cleanImage: true,
    policy: VOLUME_POLICY,
    kernel: 'kernel-fixture',
    artifacts,
    volume: {
      bytes: 67_108_864,
      blockBytes: 4096,
      blocks: 16_000,
      inodes: 4096,
      backing: 'reserved-loop',
    },
    results: Object.fromEntries(
      LAB_PHASES.map((phase) => [
        phase,
        Object.fromEntries(LAB_CHECKS.map((check) => [check, true])),
      ]),
    ),
  }
  const validators = volumeReceipt(artifacts).slice(3, -1)
  const fixture = [
    'import builtins, io, sys',
    'scenario, payload = sys.argv[1:3]',
    'sys.argv = sys.argv[2:]',
    'def fixture_open(path, **_):',
    '    if scenario == "missing": raise FileNotFoundError()',
    '    return io.StringIO(payload)',
    'builtins.open = fixture_open',
  ]
  const args = [
    '/fixture',
    VOLUME_POLICY,
    artifacts.worker,
    artifacts.engineHost,
    artifacts.piChild,
    artifacts.confinement,
    '67108864',
    '4096',
    '16000',
    '4096',
    'reserved-loop',
    'kernel-fixture',
  ]

  for (const [scenario, value] of [
    ['accepted', data],
    ['missing', data],
    ['other-policy', { ...data, policy: 'old' }],
    ['dirty-image', { ...data, cleanImage: false }],
    ['wrong-volume', { ...data, volume: { ...data.volume, inodes: 1024 } }],
    ['wrong-artifacts', { ...data, artifacts: { ...artifacts, worker: 'old' } }],
    ['wrong-confinement', { ...data, artifacts: { ...artifacts, confinement: 'old' } }],
    ['missing-stage', { ...data, results: { ...data.results, update: {} } }],
    [
      'failed-test',
      {
        ...data,
        results: { ...data.results, initial: { ...data.results.initial, [LAB_CHECKS[0]]: false } },
      },
    ],
  ] as const) {
    const result = python([...fixture, ...validators], scenario, JSON.stringify(value), ...args)

    expect(result.status, scenario).toBe(scenario === 'accepted' ? 0 : 1)
  }
})

test('the write proof rejects unbounded writable mounts, unconfirmed temp mounts and incorrect device or sizes', () => {
  const fixture = [
    'import builtins, io, resource, sys, types',
    'scenario = sys.argv[1]',
    'sys.argv[1:] = ["8:2"]',
    'os = types.ModuleType("os")',
    'os.W_OK = 2',
    'os.access = lambda *_: scenario != "not-writable"',
    'os.stat = lambda _: types.SimpleNamespace(st_dev=2)',
    'os.major = lambda _: 8',
    'os.minor = lambda value: value if scenario != "wrong-device" else 3',
    'temp = {"/tmp": (32768, 32768), "/var/tmp": (16384, 16384), "/dev/shm": (16384, 16384)}',
    'def stats(path):',
    '    blocks, inodes = temp[path]',
    '    return types.SimpleNamespace(f_frsize=4096, f_blocks=blocks + (scenario == "oversize"), f_files=inodes + (scenario == "extra-inodes"))',
    'os.statvfs = stats',
    'sys.modules["os"] = os',
    'resource.getrlimit = lambda _: (0, 1) if scenario == "mqueue" else (0, 0)',
    'entries = [',
    '    "1 0 8:1 / / ro - ext4 /dev/root ro",',
    '    "2 1 8:2 /work /srv/mexerica-box/mexerica-work rw - ext4 /dev/work rw",',
    '    "3 1 0:2 / /tmp rw - tmpfs tmpfs rw",',
    '    "4 1 0:3 / /var/tmp rw - tmpfs tmpfs rw",',
    '    "5 1 0:4 / /dev/shm rw - tmpfs tmpfs rw",',
    ']',
    'if scenario == "extra-mount": entries.append("6 1 8:1 /spool /var/spool rw - ext4 /dev/root rw")',
    'if scenario == "missing-tmp": entries.pop()',
    'builtins.open = lambda *_, **__: io.StringIO("\\n".join(entries))',
  ]

  for (const scenario of [
    'accepted',
    'wrong-device',
    'not-writable',
    'extra-mount',
    'missing-tmp',
    'oversize',
    'extra-inodes',
    'mqueue',
  ]) {
    const result = python([...fixture, ...writePolicyProbe], scenario)

    expect(result.stderr.toString()).toBe('')
    expect(result.status, scenario).toBe(scenario === 'accepted' ? 0 : 1)
  }
})

test('reserved unwritten extents pass, but sparse, shared or rebound files do not', () => {
  const fixture = [
    'import stat, struct, sys, types',
    'scenario = sys.argv[1]',
    'sys.argv[1:] = ["/fixture", "8192", "42", "8:1"]',
    'os = types.ModuleType("os")',
    'os.O_RDONLY = os.O_NOFOLLOW = os.O_CLOEXEC = 0',
    'os.open = lambda *_: 6',
    'os.close = lambda *_: None',
    'os.major = lambda _: 8',
    'os.minor = lambda _: 1',
    'os.fstat = lambda _: types.SimpleNamespace(st_mode=stat.S_IFREG | 0o600, st_uid=0, st_size=8192, st_dev=1, st_ino=43 if scenario == "rebound" else 42, st_blocks=8 if scenario == "sparse" else 16)',
    'sys.modules["os"] = os',
    'def ioctl(fd, operation, data, mutable):',
    '    assert (fd, operation, mutable) == (6, 0xC020660B, True)',
    '    struct.pack_into("=QQIIII", data, 0, 0, 8192, 0, 2, 32, 0)',
    '    struct.pack_into("=QQQQQIIII", data, 32, 0, 4096, 4096, 0, 0, 0x800, 0, 0, 0)',
    '    struct.pack_into("=QQQQQIIII", data, 88, 8192 if scenario == "gap" else 4096, 8192, 4096, 0, 0, 0x2001 if scenario == "shared" else 1, 0, 0, 0)',
    'fcntl = types.ModuleType("fcntl")',
    'fcntl.ioctl = ioctl',
    'sys.modules["fcntl"] = fcntl',
  ]

  for (const scenario of ['accepted', 'gap', 'sparse', 'rebound', 'shared']) {
    const result = python([...fixture, ...reservedExtentProbe], scenario)

    expect(result.stderr.toString()).toBe('')
    expect(result.status, scenario).toBe(scenario === 'accepted' ? 0 : 1)
  }
})
