import assert from 'node:assert/strict'
import test from 'node:test'

import { syncQueued } from '../../components/agent/panel/queuedAutoSend.ts'

import { announcesComputerWait, localDeadline } from './contract.ts'
import { remainingLabel, tickMs } from './countdown.ts'

import type { Tab } from '../../components/agent/panel/model.ts'

const HOUR = 60 * 60_000

test('only a server announcing version 2 holds sends for an offline computer', () => {
  assert.equal(
    announcesComputerWait({
      computerWait: { version: 2, maxWaitSeconds: 86_400, cancel: true, prepareDraft: true },
    }),
    true,
  )
  for (const body of [
    undefined,
    null,
    {},
    { computerWait: true },
    { computerWait: { version: 1 } },
  ])
    assert.equal(announcesComputerWait(body), false)
})

test('the countdown follows the server clock, not this computer’s', () => {
  const now = Date.parse('2026-12-15T12:00:00.000Z')
  const expiresAt = '2026-12-16T12:00:00.000Z'

  // This computer runs five minutes fast: the deadline moves five minutes later on its clock.
  assert.equal(
    localDeadline(expiresAt, '2026-12-15T11:55:00.000Z', now),
    Date.parse(expiresAt) + 5 * 60_000,
  )
  assert.equal(localDeadline(expiresAt, undefined, now), Date.parse(expiresAt))
  assert.equal(localDeadline(expiresAt, 'not a date', now), Date.parse(expiresAt))
})

test('time left reads in hours, then minutes, then seconds, and never below zero', () => {
  assert.equal(remainingLabel(23 * HOUR + 42 * 60_000), '23h 42min')
  assert.equal(remainingLabel(42 * 60_000 + 15_000), '42min 15s')
  assert.equal(remainingLabel(45_000), '45s')
  assert.equal(remainingLabel(-1), '0s')
  assert.equal(tickMs(2 * HOUR), 30_000)
  assert.equal(tickMs(30 * 60_000), 1_000)
})

test('a held send in the server queue keeps its deadline on this computer’s clock', () => {
  const tab = { id: 't', sessionId: 's', messages: [], queued: [] } as unknown as Tab
  const synced = syncQueued(
    tab,
    [
      {
        id: 'm1',
        mine: true,
        text: 'Revise as alterações',
        computerWait: { waitId: 'w1', expiresAt: '2026-12-16T12:00:00.000Z', runtimeLabel: 'Mac' },
      },
      { id: 'm2', mine: true, text: 'next' },
    ],
    undefined,
    undefined,
    new Date(Date.now() - 60_000).toISOString(),
  )
  const [held, plain] = synced.queued ?? []

  assert.equal(held?.computerWait?.waitId, 'w1')
  assert.equal(held?.computerWait?.runtimeLabel, 'Mac')
  // The server's clock was a minute behind, so the deadline is a minute later here.
  const shift =
    Date.parse(held?.computerWait?.expiresAt ?? '') - Date.parse('2026-12-16T12:00:00.000Z')

  assert.ok(Math.abs(shift - 60_000) < 5_000)
  assert.equal(plain?.computerWait, undefined)
})
