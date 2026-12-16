// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { quotaCredit } from '../components/agent/panel/creditNotice.ts'

import {
  OPENROUTER_BUDGET_WINDOW,
  OPENROUTER_FREE_DAILY_WINDOW,
  actionableQuota,
  formatResetsDuration,
  formatResetsIn,
  formatUsd,
  quotaDetailLines,
  quotaRows,
  quotaNote,
  quotaSignedOut,
  quotaSummary,
  quotaTone,
  quotaWindowTone,
} from './runtimeQuota.ts'

import type { RuntimeQuota } from '../types/runtime.ts'

const now = new Date('2026-09-15T12:20:00Z')

function quota(windows: RuntimeQuota['windows'], available = true): RuntimeQuota {
  return {
    runtimeId: 'r1',
    provider: 'claude-code',
    fetchedAt: now.toISOString(),
    available,
    windows,
  }
}

test('summary follows the most constrained window', () => {
  const q = quota([
    { id: 'five_hour', label: '5-hour', usedPercent: 38, resetsAt: null },
    { id: 'seven_day', label: 'Weekly', usedPercent: 62.4, resetsAt: null },
  ])

  assert.equal(quotaSummary(q), '37% left')
  assert.equal(quotaTone(q), 'ok')
})

test('exhausted and warning tones', () => {
  assert.equal(
    quotaSummary(quota([{ id: 'a', label: 'A', usedPercent: 100, resetsAt: null }])),
    '0% left',
  )
  assert.equal(
    quotaTone(quota([{ id: 'a', label: 'A', usedPercent: 100, resetsAt: null }])),
    'exhausted',
  )
  assert.equal(
    quotaTone(quota([{ id: 'a', label: 'A', usedPercent: 80, resetsAt: null }])),
    'warning',
  )
})

test('each window carries its own tone', () => {
  const tones = [79, 80, 100].map((usedPercent) =>
    quotaWindowTone({ id: 'a', label: 'A', usedPercent, resetsAt: null }),
  )

  assert.deepEqual(tones, ['ok', 'warning', 'exhausted'])
})

test('unavailable quota has no summary or details', () => {
  assert.equal(quotaSummary(quota([], false)), null)
  assert.equal(quotaSummary(undefined), null)
  assert.deepEqual(quotaDetailLines(quota([], false), now), [])
})

test('detail lines carry usage and reset timing', () => {
  const lines = quotaDetailLines(
    quota([
      { id: 'five_hour', label: '5-hour', usedPercent: 38, resetsAt: '2026-09-15T14:30:00Z' },
      { id: 'seven_day', label: 'Weekly', usedPercent: 12, resetsAt: '2026-09-18T09:00:00Z' },
      { id: 'x', label: 'Other', usedPercent: 5, resetsAt: null },
    ]),
    now,
  )

  assert.equal(lines.length, 3)
  assert.equal(lines[0], '5-hour: 62% left · resets in 2h 10m')
  assert.equal(lines[1], 'Weekly: 88% left · resets in 2d 20h')
  assert.equal(lines[2], 'Other: 95% left')
})

test('resets in: days and hours, then hours and minutes, then minutes', () => {
  const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000).toISOString()

  assert.equal(formatResetsIn(at(2 * 1440 + 5 * 60 + 59), now), 'resets in 2d 5h')
  assert.equal(formatResetsIn(at(1440), now), 'resets in 1d 0h')
  assert.equal(formatResetsIn(at(3 * 60 + 20), now), 'resets in 3h 20m')
  assert.equal(formatResetsIn(at(60), now), 'resets in 1h 0m')
  assert.equal(formatResetsIn(at(12), now), 'resets in 12m')
  // Under a minute still reads as a minute away, never as "0m".
  assert.equal(formatResetsIn(at(0.25), now), 'resets in 1m')
})

test('the bare duration is what follows "resets in"', () => {
  const at = new Date(now.getTime() + (2 * 1440 + 5 * 60) * 60_000).toISOString()

  assert.equal(formatResetsDuration(at, now), '2d 5h')
  assert.equal(formatResetsDuration(null, now), null)
})

test('resets in is hidden when the reset is unknown or past', () => {
  assert.equal(formatResetsIn(null, now), null)
  assert.equal(formatResetsIn(undefined, now), null)
  assert.equal(formatResetsIn('garbage', now), null)
  assert.equal(formatResetsIn(now.toISOString(), now), null)
  assert.equal(formatResetsIn('2026-09-15T11:00:00Z', now), null)
})

test('an unavailable quota shows the reason the agent gave, and nothing else does', () => {
  const offline: RuntimeQuota = {
    runtimeId: 'r1',
    provider: 'claude-code',
    fetchedAt: now.toISOString(),
    available: false,
    reason: 'Sign in required',
    windows: [],
  }

  assert.equal(quotaNote(offline), 'Sign in required')
  assert.equal(quotaSummary(offline), null)
  assert.equal(quotaNote({ ...offline, reason: undefined }), null)
  assert.equal(quotaNote(undefined), null)
  assert.equal(
    quotaNote(quota([{ id: 'seven_day', label: 'Weekly', usedPercent: 12, resetsAt: null }])),
    null,
  )
})

test('only the probe finding no sign-in reads as signed out', () => {
  const signedOut: RuntimeQuota = { ...quota([], false), reason: 'Sign in required' }

  assert.equal(quotaSignedOut(signedOut), true)
  assert.equal(quotaSignedOut({ ...signedOut, reason: 'HTTP 401' }), false)
  assert.equal(quotaSignedOut({ ...signedOut, reason: 'Usage lookup failed' }), false)
  assert.equal(quotaSignedOut({ ...signedOut, available: true }), false)
  assert.equal(quotaSignedOut(undefined), false)
})

const usd = (value: number) =>
  new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' }).format(value)
const budgetWindow = {
  id: OPENROUTER_BUDGET_WINDOW,
  label: 'Key budget',
  usedPercent: 25.5,
  resetsAt: '2026-10-01T00:00:00.000Z',
  limitUsd: 100,
  remainingUsd: 74.5,
}
const freeWindow = {
  id: OPENROUTER_FREE_DAILY_WINDOW,
  label: 'Free models · Daily',
  usedPercent: 24,
  resetsAt: '2026-09-16T00:00:00.000Z',
  limitRequests: 50,
  remainingRequests: 38,
}
const openRouter = (windows: RuntimeQuota['windows']): RuntimeQuota => ({
  ...quota(windows),
  provider: 'opencode',
  source: 'openrouter',
  plan: 'OpenRouter',
})

test('an OpenRouter key shows both of its windows, each under its own name', () => {
  // The free-model day is the tighter one, yet the budget still has its row.
  const both = openRouter([{ ...budgetWindow, usedPercent: 10 }, freeWindow])

  assert.deepEqual(
    quotaRows(both).map((row) => [row.name, row.window.id]),
    [
      ['Budget', OPENROUTER_BUDGET_WINDOW],
      ['Free/day', OPENROUTER_FREE_DAILY_WINDOW],
    ],
  )
  assert.deepEqual(
    quotaRows(openRouter([budgetWindow])).map((row) => row.name),
    ['Budget'],
  )
  assert.deepEqual(
    quotaRows(openRouter([freeWindow])).map((row) => row.name),
    ['Free/day'],
  )
  assert.deepEqual(quotaRows({ ...openRouter([]), available: false }), [])
})

test('OpenRouter lines read in dollars and requests, with their resets', () => {
  assert.deepEqual(quotaDetailLines(openRouter([budgetWindow, freeWindow]), now), [
    `Key budget · ${usd(74.5)} of ${usd(100)} left · resets in 15d 11h`,
    'Free models · 38 of 50 requests left · resets in 11h 40m',
  ])
  assert.equal(
    quotaSummary(openRouter([budgetWindow, freeWindow])),
    `${usd(74.5)} left · 38 free requests left today`,
  )
  assert.equal(quotaSummary(openRouter([freeWindow])), '38 free requests left today')
})

test('a positive balance under a cent never reads as spent', () => {
  assert.equal(formatUsd(0.004), `<${usd(0.01)}`)
  assert.equal(formatUsd(0), usd(0))
  assert.equal(formatUsd(-1), usd(0))
  assert.equal(formatUsd(12.345), usd(12.345))
})

test('an OpenRouter window without its figures falls back to the percentage', () => {
  const { remainingUsd: _left, limitUsd: _limit, ...bare } = budgetWindow

  assert.deepEqual(quotaDetailLines(openRouter([bare]), now), [
    'Key budget: 74% left · resets in 15d 11h',
  ])
  assert.equal(quotaSummary(openRouter([bare])), 'Key budget: 74% left')
})

test('an OpenRouter budget is never a Box’s free credit', () => {
  assert.equal(quotaCredit(openRouter([budgetWindow, freeWindow])), null)
})

test('OpenRouter figures never rank a runtime or prompt for CLI sign-in', () => {
  const openRouterQuota = openRouter([{ ...budgetWindow, usedPercent: 100 }])

  assert.equal(actionableQuota(openRouterQuota), undefined)
  assert.equal(
    quotaSignedOut({ ...openRouterQuota, available: false, reason: 'Sign in required' }),
    false,
  )
  const subscription = quota([{ ...budgetWindow, id: 'seven_day' }])

  assert.equal(actionableQuota(subscription), subscription)
})

test('rounding to 100% does not exhaust a positive allowance', () => {
  assert.equal(
    quotaTone(openRouter([{ ...budgetWindow, usedPercent: 100, remainingUsd: 0.004 }])),
    'warning',
  )
  assert.equal(
    quotaTone(openRouter([{ ...freeWindow, usedPercent: 100, remainingRequests: 1 }])),
    'warning',
  )
})
