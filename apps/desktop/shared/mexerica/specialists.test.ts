import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  analyzeSpace,
  parseMaintenance,
  readMaintenanceOffer,
  setMaintenance,
} from './specialists.ts'

const TEAM = 'b'.repeat(24)
const run = {
  id: 'one',
  askedBy: 'berga',
  device: { id: 'mac', label: 'Mac' },
  report: {
    scan: 1,
    measured: 1,
    places: 2,
    freeBytes: 1,
    totalBytes: 2,
    items: [
      { id: 'npm', verdict: 'again', bytes: 3, idleDays: 9, partial: false },
      { id: 'fromTheFuture', verdict: 'again', bytes: 3, idleDays: 9, partial: false },
      { id: 'codex', verdict: 'fromTheFuture', bytes: 3, idleDays: 0, partial: true },
    ],
    unread: ['downloads', 'fromTheFuture'],
  },
  at: '2026-12-28T12:00:00.000Z',
}

test('an older server, or any failure, offers nothing', async () => {
  assert.equal(await readMaintenanceOffer(() => Promise.reject(new Error('404'))), false)
  assert.equal(await readMaintenanceOffer(async () => ({})), false)
  assert.equal(await readMaintenanceOffer(async () => ({ maintenance: 1 })), true)
})

test('an area it does not know is left out, and an unknown reason leaves the person to decide', () => {
  const [parsed] = parseMaintenance({ on: true, runs: [run] }).runs

  assert.deepEqual(
    parsed?.report.items.map((item) => [item.id, item.verdict]),
    [
      ['npm', 'again'],
      ['codex', 'ask'],
    ],
  )
  assert.deepEqual(parsed?.report.unread, ['downloads'])
  assert.throws(() => parseMaintenance({ on: true, runs: [{ ...run, at: 'soon' }] }))
})

test('it asks only to look and to switch', async () => {
  const calls: unknown[] = []
  const request = async (...call: unknown[]) => {
    calls.push(call)

    return call[0] === 'PUT' ? { on: false } : run
  }

  await analyzeSpace(request, TEAM, 'mac')
  await analyzeSpace(request, TEAM, 'mac', 5)
  assert.equal(await setMaintenance(request, TEAM, false), false)
  assert.deepEqual(calls, [
    ['POST', `/mexerica-specialists/maintenance/analyses?teamId=${TEAM}`, { deviceId: 'mac' }],
    [
      'POST',
      `/mexerica-specialists/maintenance/analyses?teamId=${TEAM}`,
      { deviceId: 'mac', scan: 5 },
    ],
    ['PUT', `/mexerica-specialists/maintenance?teamId=${TEAM}`, { on: false }],
  ])
})
