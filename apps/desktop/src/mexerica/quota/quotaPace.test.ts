// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  calculateQuotaPace,
  quotaPaceLabel,
  quotaPaceSummary,
  quotaWindowDurationMs,
  quotaWindowPace,
} from './quotaPace.ts'

import type { RuntimeQuotaWindow } from '../../types/runtime.ts'

const HOUR = 3_600_000
const DAY = 24 * HOUR
const WEEK = 7 * DAY
const NOW = new Date('2026-12-19T12:00:00Z')

const win = (overrides: Partial<RuntimeQuotaWindow> = {}): RuntimeQuotaWindow => ({
  id: 'w',
  label: '5-hour',
  usedPercent: 50,
  resetsAt: new Date(NOW.getTime() + 2.5 * HOUR).toISOString(),
  ...overrides,
})

test('quotaWindowDurationMs parses known fixed durations', () => {
  assert.equal(quotaWindowDurationMs(win({ label: '5-hour' })), 5 * HOUR)
  assert.equal(quotaWindowDurationMs(win({ label: '1-hour' })), HOUR)
  assert.equal(quotaWindowDurationMs(win({ label: 'Gemini · 5-hour' })), 5 * HOUR)
  assert.equal(quotaWindowDurationMs(win({ label: 'Daily' })), DAY)
  assert.equal(quotaWindowDurationMs(win({ label: 'Weekly' })), WEEK)
  assert.equal(quotaWindowDurationMs(win({ label: 'Weekly · Opus' })), WEEK)
})

test('quotaWindowDurationMs returns null for unknown or monetary windows', () => {
  assert.equal(quotaWindowDurationMs(win({ label: 'Rolling window' })), null)
  assert.equal(quotaWindowDurationMs(win({ label: 'Monthly' })), null)
  assert.equal(quotaWindowDurationMs(win({ label: 'Other' })), null)
  assert.equal(quotaWindowDurationMs(win({ label: '0-hour' })), null)
  assert.equal(quotaWindowDurationMs(win({ label: '5-hour', remainingUsd: 10 })), null)
  assert.equal(quotaWindowDurationMs(win({ label: 'Weekly', limitUsd: 50 })), null)
})

test('calculateQuotaPace classifies under, on, and ahead of pace', () => {
  const halfLeft = new Date(NOW.getTime() + 2.5 * HOUR).toISOString()

  assert.deepEqual(
    calculateQuotaPace({
      usedPercent: 30,
      resetsAt: halfLeft,
      windowDurationMs: 5 * HOUR,
      now: NOW,
    }),
    { status: 'under', positionPercent: 50, timeLeftPercent: 50, quotaLeftPercent: 70 },
  )
  assert.deepEqual(
    calculateQuotaPace({
      usedPercent: 52,
      resetsAt: halfLeft,
      windowDurationMs: 5 * HOUR,
      now: NOW,
    }),
    { status: 'on', positionPercent: 50, timeLeftPercent: 50, quotaLeftPercent: 48 },
  )
  assert.deepEqual(
    calculateQuotaPace({
      usedPercent: 70,
      resetsAt: halfLeft,
      windowDurationMs: 5 * HOUR,
      now: NOW,
    }),
    { status: 'ahead', positionPercent: 50, timeLeftPercent: 50, quotaLeftPercent: 30 },
  )
})

test('positionPercent follows the remaining-quota direction and clamps to 0..100', () => {
  const quarterLeft = new Date(NOW.getTime() + 1.25 * HOUR).toISOString()
  const pace = calculateQuotaPace({
    usedPercent: 75,
    resetsAt: quarterLeft,
    windowDurationMs: 5 * HOUR,
    now: NOW,
  })

  assert.equal(pace?.timeLeftPercent, 25)
  assert.equal(pace?.positionPercent, 25)

  const justReset = new Date(NOW.getTime() + 5 * HOUR).toISOString()
  const full = calculateQuotaPace({
    usedPercent: -10,
    resetsAt: justReset,
    windowDurationMs: 5 * HOUR,
    now: NOW,
  })

  assert.equal(full?.timeLeftPercent, 100)
  assert.equal(full?.positionPercent, 100)
  assert.equal(full?.quotaLeftPercent, 100)

  const nearEnd = new Date(NOW.getTime() + 1_000).toISOString()
  const empty = calculateQuotaPace({
    usedPercent: 120,
    resetsAt: nearEnd,
    windowDurationMs: 5 * HOUR,
    now: NOW,
  })

  assert.equal(empty?.timeLeftPercent, 0)
  assert.equal(empty?.positionPercent, 0)
  assert.equal(empty?.quotaLeftPercent, 0)
})

test('early window stabilization avoids false under/ahead flicker', () => {
  // 2% elapsed (98% left)
  const resetsAt = new Date(NOW.getTime() + 0.98 * 5 * HOUR).toISOString()

  assert.equal(
    calculateQuotaPace({ usedPercent: 0, resetsAt, windowDurationMs: 5 * HOUR, now: NOW })?.status,
    'on',
  )
  assert.equal(
    calculateQuotaPace({ usedPercent: 14.9, resetsAt, windowDurationMs: 5 * HOUR, now: NOW })
      ?.status,
    'on',
  )
  assert.equal(
    calculateQuotaPace({ usedPercent: 15, resetsAt, windowDurationMs: 5 * HOUR, now: NOW })?.status,
    'ahead',
  )
})

test('calculateQuotaPace returns null for invalid, missing, expired, or out-of-range inputs', () => {
  const validReset = new Date(NOW.getTime() + HOUR).toISOString()

  assert.equal(
    calculateQuotaPace({ usedPercent: 20, resetsAt: null, windowDurationMs: 5 * HOUR, now: NOW }),
    null,
  )
  assert.equal(
    calculateQuotaPace({
      usedPercent: 20,
      resetsAt: undefined,
      windowDurationMs: 5 * HOUR,
      now: NOW,
    }),
    null,
  )
  assert.equal(
    calculateQuotaPace({
      usedPercent: 20,
      resetsAt: 'not-a-date',
      windowDurationMs: 5 * HOUR,
      now: NOW,
    }),
    null,
  )
  assert.equal(
    calculateQuotaPace({
      usedPercent: 20,
      resetsAt: NOW.toISOString(),
      windowDurationMs: 5 * HOUR,
      now: NOW,
    }),
    null,
  )
  assert.equal(
    calculateQuotaPace({
      usedPercent: 20,
      resetsAt: new Date(NOW.getTime() - 1000).toISOString(),
      windowDurationMs: 5 * HOUR,
      now: NOW,
    }),
    null,
  )
  assert.deepEqual(
    calculateQuotaPace({
      usedPercent: 20,
      resetsAt: new Date(NOW.getTime() + 5 * HOUR + 30_000).toISOString(),
      windowDurationMs: 5 * HOUR,
      now: NOW,
    }),
    { status: 'ahead', positionPercent: 100, timeLeftPercent: 100, quotaLeftPercent: 80 },
  )
  assert.equal(
    calculateQuotaPace({
      usedPercent: 20,
      resetsAt: new Date(NOW.getTime() + 5 * HOUR + 61_000).toISOString(),
      windowDurationMs: 5 * HOUR,
      now: NOW,
    }),
    null,
  )
  assert.equal(
    calculateQuotaPace({
      usedPercent: Number.NaN,
      resetsAt: validReset,
      windowDurationMs: 5 * HOUR,
      now: NOW,
    }),
    null,
  )
  assert.equal(
    calculateQuotaPace({ usedPercent: 20, resetsAt: validReset, windowDurationMs: null, now: NOW }),
    null,
  )
  assert.equal(
    calculateQuotaPace({ usedPercent: 20, resetsAt: validReset, windowDurationMs: 0, now: NOW }),
    null,
  )
  assert.equal(
    calculateQuotaPace({ usedPercent: 20, resetsAt: validReset, windowDurationMs: -10, now: NOW }),
    null,
  )
  assert.equal(
    calculateQuotaPace({
      usedPercent: 20,
      resetsAt: validReset,
      windowDurationMs: Number.NaN,
      now: NOW,
    }),
    null,
  )
  assert.equal(
    calculateQuotaPace({
      usedPercent: 20,
      resetsAt: validReset,
      windowDurationMs: Number.POSITIVE_INFINITY,
      now: NOW,
    }),
    null,
  )
  assert.equal(
    calculateQuotaPace({
      usedPercent: 20,
      resetsAt: validReset,
      windowDurationMs: 5 * HOUR,
      now: new Date(Number.NaN),
    }),
    null,
  )
})

test('quotaWindowPace, quotaPaceLabel, and quotaPaceSummary compose cleanly', () => {
  const pace = quotaWindowPace(
    win({
      label: 'Weekly · Opus',
      usedPercent: 80,
      resetsAt: new Date(NOW.getTime() + 3.5 * DAY).toISOString(),
    }),
    NOW,
  )

  assert.deepEqual(pace, {
    status: 'ahead',
    positionPercent: 50,
    timeLeftPercent: 50,
    quotaLeftPercent: 20,
  })
  assert.equal(quotaPaceLabel('under'), 'Under pace')
  assert.equal(quotaPaceLabel('on'), 'On pace')
  assert.equal(quotaPaceLabel('ahead'), 'Ahead of pace')
  assert.equal(quotaPaceSummary(pace), 'Ahead of pace · 50% of window left')
  assert.equal(quotaWindowPace(win({ label: 'Monthly' }), NOW), null)
})

test('clamps over-100 usedPercent and applies normal tolerance at exact 5% elapsed boundary', () => {
  // Exact 5% elapsed in a 5-hour window = 4h 45m remaining.
  const atBoundary = new Date(NOW.getTime() + 4.75 * HOUR).toISOString()

  assert.equal(
    calculateQuotaPace({
      usedPercent: 11,
      resetsAt: atBoundary,
      windowDurationMs: 5 * HOUR,
      now: NOW,
    })?.status,
    'ahead',
  )
  assert.equal(
    calculateQuotaPace({
      usedPercent: 10,
      resetsAt: atBoundary,
      windowDurationMs: 5 * HOUR,
      now: NOW,
    })?.status,
    'on',
  )
  assert.deepEqual(
    calculateQuotaPace({
      usedPercent: 120,
      resetsAt: new Date(NOW.getTime() + 2.5 * HOUR).toISOString(),
      windowDurationMs: 5 * HOUR,
      now: NOW,
    }),
    { status: 'ahead', positionPercent: 50, timeLeftPercent: 50, quotaLeftPercent: 0 },
  )
})
