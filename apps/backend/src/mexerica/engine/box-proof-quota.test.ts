import { spawnSync } from 'node:child_process'

import { expect, test } from 'bun:test'

import { BLOCKS, INODES } from './box-isolation-policy'
import { proofCommand } from './box-isolation-scripts'

test('the quota proof rejects failed, partial and unenforced hard limits without touching a device', () => {
  const proof = proofCommand({
    worker: 'a'.repeat(64),
    engineHost: 'b'.repeat(64),
    piChild: 'c'.repeat(64),
    confinement: 'd'.repeat(64),
  })
  const quota = /<<'BOX_QUOTA'\n([\s\S]+?)\nBOX_QUOTA/u.exec(proof)?.[1]

  expect(quota).toBeDefined()
  const dummy = [
    'import sys, types',
    'scenario = sys.argv[1]',
    `sys.argv[1:] = ["/fixture", "42", "${String(BLOCKS)}", "${String(INODES)}"]`,
    'fake = types.ModuleType("ctypes")',
    'fake.Structure = object',
    'fake.c_uint32 = fake.c_uint64 = fake.c_int = int',
    'fake.byref = lambda result: result',
    'class Kernel:',
    '    def quotactl(self, operation, device, uid, result):',
    '        if operation != 0x80000700 or device != b"/fixture" or uid != 42:',
    '            return -1',
    '        if scenario == "error": return -1',
    '        result.valid = 4 if scenario == "partial" else 5',
    `        result.bhard = 0 if scenario == "blocks" else ${String(BLOCKS)}`,
    `        result.ihard = 0 if scenario == "inodes" else ${String(INODES)}`,
    '        return 0',
    'fake.CDLL = lambda _: Kernel()',
    'sys.modules["ctypes"] = fake',
  ]

  for (const scenario of ['isolated', 'error', 'partial', 'blocks', 'inodes']) {
    const result = spawnSync('/usr/bin/python3', [
      '-I',
      '-S',
      '-c',
      [...dummy, quota].join('\n'),
      scenario,
    ])

    expect(result.stderr.toString()).toBe('')
    expect(result.status, scenario).toBe(scenario === 'isolated' ? 0 : 1)
  }
})
