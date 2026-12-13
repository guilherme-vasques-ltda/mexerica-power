import assert from 'node:assert/strict'
import { test } from 'node:test'

import { summarize } from './mexerica/engine/benchmark.mjs'
import { checkPair, completed, installation } from './mexerica/engine/upgrade-inputs.mjs'

const before = { version: '1.8.0', root: 'prior', sha256: 'a', target: 'linux-x64' }
const after = { version: '1.10.0', root: 'candidate', sha256: 'b', target: 'linux-x64' }

test('upgrade inputs must be two distinct builds in increasing numeric version order', async () => {
  checkPair(before, after)
  assert.throws(() => checkPair(after, before))
  for (const field of ['version', 'root', 'sha256'])
    assert.throws(() => checkPair(before, { ...after, [field]: before[field] }))
  assert.throws(() => checkPair(before, { ...after, version: '1.11.0-dev' }))
  assert.throws(() => checkPair(before, { ...after, target: 'linux-arm64' }))
  await assert.rejects(installation('relative'))
})

test('warm and cold samples never mix, and incomplete or invalid measurements fail', () => {
  function samples(phase, start) {
    return [1, 2, 3].map((round) => ({
      version: '1.8.0',
      phase,
      round,
      count: 1,
      readyMs: start + round,
      elapsedMs: start + 35,
      workerCpuMs: 125,
      peakRssKiB: [70, 50, 90][round - 1],
      requestBytesPerTask: 1800,
      workerTokens: [30],
    }))
  }
  const rows = [...samples('cold', 90), ...samples('warm', 65)]
  const [cold, warm] = summarize(rows)
  assert.equal(cold.readyMs, 92)
  assert.equal(warm.readyMs, 67)
  assert.equal(warm.peakRssKiB, 70)
  assert.throws(() => summarize(rows.slice(1)))
  assert.throws(() => summarize([...rows, rows[0]]))
  rows[0].workerTokens = [29]
  rows[3].workerTokens = [31]
  assert.throws(() => summarize(rows))
  rows[0].workerTokens = [30]
  rows[3].workerTokens = [30]
  rows[0].workerCpuMs = NaN
  assert.throws(() => summarize(rows))
})

test('missing, deferred or skipped contract cases cannot pass an upgrade', () => {
  const clean = { tests: 8, pass: 8, fail: 0, skipped: 0, todo: 0, cancelled: 0 }

  assert.deepEqual(completed(clean), { pass: 8, skipped: 0 })
  for (const field of ['skipped', 'fail', 'todo', 'cancelled'])
    assert.throws(() => completed({ ...clean, [field]: 1 }))
  assert.throws(() => completed({ ...clean, pass: 7 }))
  assert.throws(() => completed({ ...clean, tests: 0, pass: 0 }))
})
