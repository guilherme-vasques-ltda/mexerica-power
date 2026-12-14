// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'

const require = createRequire(import.meta.url)
const engine = dirname(fileURLToPath(import.meta.url))
const offMac = process.platform !== 'darwin'

test('build checks arguments and never emits a non-Mac addon', { skip: !offMac }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'mac-approval-build-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const build = join(engine, 'mac-approval-build.sh')
  const output = join(dir, 'unused.node')
  const usage = spawnSync('sh', [build], { encoding: 'utf8' })
  assert.equal(usage.status, 2)
  assert.match(usage.stderr, /^Usage:/)
  const linux = spawnSync('sh', [build, dir, output], { encoding: 'utf8' })
  assert.equal(linux.status, 1)
  assert.match(linux.stderr, /must be built with the macOS SDK/)
  assert.equal(existsSync(output), false)
})

const goodDigest = Buffer.alloc(32, 0x58)
const invalid = [
  [],
  [goodDigest],
  [goodDigest, 'OK', goodDigest],
  [new Uint8Array(32), 'OK'],
  [new Uint16Array(16), 'OK'],
  [new ArrayBuffer(32), 'OK'],
  [Buffer.alloc(31), 'OK'],
  [Buffer.alloc(33), 'OK'],
  [goodDigest, new String('OK')],
  [goodDigest, ''],
  [goodDigest, 'a\0b'],
  [goodDigest, 'a\nb'],
  [goodDigest, 'a\x7fb'],
  [goodDigest, 'é'.repeat(257)],
]

test('portable native parser checks arguments and copies only the 32 digest bytes', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'mac-approval-input-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const headers = process.env.NODE_API_HEADERS ?? join(dirname(process.execPath), '../include/node')
  const output = join(dir, 'mac-approval-input-test.node')
  const flags = offMac ? ['-shared', '-fPIC'] : ['-bundle', '-undefined', 'dynamic_lookup']
  const build = spawnSync(
    process.env.CXX ?? 'c++',
    [
      ...flags,
      '-std=c++17',
      '-Wall',
      '-Wextra',
      '-Werror',
      '-DNAPI_VERSION=8',
      '-I',
      headers,
      join(engine, 'mac-approval-input.test.cc'),
      '-o',
      output,
    ],
    { encoding: 'utf8' },
  )
  assert.ifError(build.error)
  assert.equal(build.status, 0, build.stderr)
  const inspect = require(output)
  for (const args of invalid) {
    assert.throws(() => inspect(...args), TypeError)
  }
  const backing = Buffer.alloc(64, 0x53)
  const from = backing.subarray(13, 45)
  const copy = inspect(from, 'é'.repeat(256))
  backing.fill(0)
  assert.deepEqual(copy, Buffer.alloc(32, 0x53))
})

const addon = process.env.MAC_APPROVAL_ADDON
test(
  'built addon rejects bad inputs and a host without the app identity',
  { skip: offMac },
  async () => {
    assert.ok(addon, 'set MAC_APPROVAL_ADDON to the compiled .node and run with standalone Node')
    const { publicKey, sign, cancel, remove } = require(resolve(addon))
    assert.throws(() => remove(), { code: 'ERR_MAC_APPROVAL_UNAVAILABLE' })
    for (const args of [...invalid, [goodDigest, '\u00a0 '], [goodDigest, 'a\u2028b']]) {
      const result = sign(...args)
      assert.ok(result instanceof Promise)
      await assert.rejects(result, { code: 'ERR_MAC_APPROVAL_ARGUMENT' })
    }
    assert.throws(() => publicKey(goodDigest), TypeError)
    assert.throws(() => publicKey(), { code: 'ERR_MAC_APPROVAL_UNAVAILABLE' })
    await assert.rejects(sign(goodDigest, 'Offline check'), {
      code: 'ERR_MAC_APPROVAL_UNAVAILABLE',
    })
    assert.equal(cancel(), false)
    const worker = new Worker("require(require('node:worker_threads').workerData)", {
      eval: true,
      workerData: resolve(addon),
    })
    await assert.rejects(
      new Promise((resolveWorker, rejectWorker) => {
        worker.once('error', rejectWorker)
        worker.once('exit', resolveWorker)
      }),
      { code: 'ERR_MAC_APPROVAL_UNAVAILABLE' },
    )
  },
)
