// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import {
  CLAUDE_USAGE_URL,
  claudeUsageUnsupported,
  formatResetsDuration,
  formatResetsIn,
  quotaNote,
  quotaRows,
  quotaSignedOut,
  quotaSummary,
  quotaWindowLabel,
  quotaWindowLine,
  quotaWindowTone,
  vaultUsage,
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
})

test('an exhausted window has nothing left', () => {
  assert.equal(
    quotaSummary(quota([{ id: 'a', label: 'A', usedPercent: 100, resetsAt: null }])),
    '0% left',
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
})

test('detail lines carry usage and reset timing', () => {
  const lines = quota([
    { id: 'five_hour', label: '5-hour', usedPercent: 38, resetsAt: '2026-09-15T14:30:00Z' },
    { id: 'seven_day', label: 'Weekly', usedPercent: 12, resetsAt: '2026-09-18T09:00:00Z' },
    { id: 'x', label: 'Other', usedPercent: 5, resetsAt: null },
  ]).windows.map((window) => quotaWindowLine(window, now))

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

test('a long-lived Claude sign-in says Claude does not report its plan usage', () => {
  const unsupported: RuntimeQuota = {
    ...quota([], false),
    reason: 'No usage windows reported',
    usageUnavailable: 'unsupported-credential',
  }

  assert.equal(claudeUsageUnsupported(unsupported), true)
  assert.equal(
    quotaNote(unsupported),
    'Claude doesn’t report plan usage for a long-lived access code or an API key.',
  )
  assert.equal(quotaSummary(unsupported), null)
  assert.equal(quotaSignedOut(unsupported), false)
  assert.equal(claudeUsageUnsupported({ ...unsupported, provider: 'codex' }), false)
  assert.equal(CLAUDE_USAGE_URL, 'https://claude.ai/settings/usage')
})

test('an older server leaves the marker out and its reason still reads in plain words', () => {
  const older: RuntimeQuota = { ...quota([], false), reason: 'No usage windows reported' }

  assert.equal(claudeUsageUnsupported(older), false)
  assert.equal(quotaNote(older), 'Not reported')
  assert.equal(quotaNote({ ...older, reason: 'Unrecognized usage response' }), 'Not reported')
})

test('a Vault token keeps its own note and counts as a sign-in Claude does not report', () => {
  const read = vaultUsage({ ...quota([], false), reason: 'No usage windows reported' }, true)

  assert.equal(quotaNote(read), 'Not reported for access codes from the Vault')
  assert.equal(claudeUsageUnsupported(read), true)
  assert.equal(vaultUsage(quota([], false), false)?.usageUnavailable, undefined)
})

test('in English a window keeps the name the server gave it', () => {
  for (const label of ['5-hour', 'Weekly', 'Weekly · Opus', 'Monthly', 'Rolling window'])
    assert.equal(quotaWindowLabel({ id: label, label, usedPercent: 0, resetsAt: null }), label)
})

test('a server with and one without `hours` and `scope` give the same lines', () => {
  const sent = [
    { id: 'gemini-5h', label: 'Gemini · 5-hour', hours: 5, scope: 'Gemini', usedPercent: 13 },
    {
      id: '3p-5h',
      label: 'Claude & GPT · 5-hour',
      hours: 5,
      scope: 'Claude & GPT',
      usedPercent: 9,
    },
    { id: 'seven_day', label: 'Weekly', hours: 168, usedPercent: 40 },
    { id: 'seven_day_opus', label: 'Weekly · Opus', hours: 168, scope: 'Opus', usedPercent: 88 },
    { id: 'monthly', label: 'Monthly', hours: 720, usedPercent: 95 },
  ].map((window) => ({ ...window, resetsAt: null }))
  const old = sent.map(({ hours: _hours, scope: _scope, ...window }) => window)
  const lines = (windows: RuntimeQuota['windows']) =>
    quotaRows(quota(windows)).map(({ name, scope, window }) => [name, scope, window.id])

  assert.deepEqual(lines(sent), [
    ['5h Gemini', 'Gemini', 'gemini-5h'],
    ['Week', undefined, 'seven_day'],
  ])
  assert.deepEqual(lines(old), lines(sent))

  const rolling = { id: 'rolling', label: 'Rolling window', usedPercent: 20, resetsAt: null }

  assert.deepEqual(lines([rolling]), [['Roll', undefined, 'rolling']])
})
