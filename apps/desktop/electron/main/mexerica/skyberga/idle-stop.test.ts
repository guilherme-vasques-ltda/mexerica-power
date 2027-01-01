// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createIdleStop, SESSION_IDLE_MS } from './idle-stop.ts'

const minute = 60_000

test('a session in use passes 30 minutes, and one left alone closes at 30', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let stops = 0
  const idle = createIdleStop(() => stops++)

  assert.equal(SESSION_IDLE_MS, 30 * minute)
  idle.start()
  for (let used = 0; used < 5; used++) {
    t.mock.timers.tick(20 * minute)
    idle.used()
  }
  assert.equal(stops, 0, '100 minutes in use')
  t.mock.timers.tick(30 * minute - 1)
  assert.equal(stops, 0)
  t.mock.timers.tick(1)
  assert.equal(stops, 1)
})

test('use after the session ended does not arm the timer again', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let stops = 0
  const idle = createIdleStop(() => stops++)

  idle.start()
  idle.clear()
  idle.used()
  t.mock.timers.tick(60 * minute)
  assert.equal(stops, 0)
})

test('a watch alone extends the session; ending it starts a fresh idle timer', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let stops = 0
  const idle = createIdleStop(() => stops++)

  idle.start()
  idle.watching(true)
  t.mock.timers.tick(60 * minute)
  assert.equal(stops, 0)
  idle.watching(false)
  t.mock.timers.tick(SESSION_IDLE_MS)
  assert.equal(stops, 1)
  idle.clear()
  idle.watching(true)
  idle.watching(false)
  t.mock.timers.tick(SESSION_IDLE_MS)
  assert.equal(stops, 1)
})
