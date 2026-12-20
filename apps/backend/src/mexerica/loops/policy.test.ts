import { describe, expect, test } from 'bun:test'

import {
  BACKOFF_MS,
  checkPrompt,
  DEFAULT_MAX_CHECKS,
  isForgotten,
  isLastCheck,
  MAX_DEADLINE_MS,
  nextCheckAt,
  planLoop,
} from './policy'

const NOW = new Date('2026-12-17T21:00:00Z')
const MIN = 60_000
const HOUR = 60 * MIN
const later = (ms: number) => new Date(NOW.getTime() + ms)

describe('planLoop', () => {
  test('defaults: first check in 15 minutes, 8 checks, a week to settle', () => {
    const plan = planLoop({ reason: 'PR merge', check: 'Is the PR merged?' }, NOW)

    expect(plan).toEqual({
      reason: 'PR merge',
      check: 'Is the PR merged?',
      firstCheckAt: later(15 * MIN),
      deadlineAt: later(7 * 24 * HOUR),
      maxChecks: DEFAULT_MAX_CHECKS,
    })
  })

  test('takes an exact time for the first check', () => {
    const plan = planLoop(
      { reason: 'r', check: 'c', at: '2026-12-18T09:00:00-03:00', deadlineHours: 48 },
      NOW,
    )

    expect(plan.firstCheckAt.toISOString()).toBe('2026-12-18T12:00:00.000Z')
  })

  test('refuses a check sooner than the minimum interval', () => {
    expect(() => planLoop({ reason: 'r', check: 'c', inMinutes: 5 }, NOW)).toThrow(
      'at least 10 minutes',
    )
    expect(() =>
      planLoop({ reason: 'r', check: 'c', at: later(5 * MIN).toISOString() }, NOW),
    ).toThrow('at least 10 minutes')
  })

  test('refuses a deadline past 30 days and a first check after the deadline', () => {
    expect(() => planLoop({ reason: 'r', check: 'c', deadlineHours: 721 }, NOW)).toThrow(
      'deadlineHours',
    )
    expect(MAX_DEADLINE_MS).toBe(720 * HOUR)
    expect(() =>
      planLoop({ reason: 'r', check: 'c', inMinutes: 180, deadlineHours: 2 }, NOW),
    ).toThrow('before the deadline')
  })

  test('refuses a local time without offset, empty text and too many checks', () => {
    expect(() => planLoop({ reason: 'r', check: 'c', at: '2026-12-18T09:00' }, NOW)).toThrow(
      'offset',
    )
    expect(() => planLoop({ reason: '  ', check: 'c' }, NOW)).toThrow('reason')
    expect(() => planLoop({ reason: 'r', check: '' }, NOW)).toThrow('check')
    expect(() => planLoop({ reason: 'r', check: 'c', maxChecks: 21 }, NOW)).toThrow('maxChecks')
    expect(() => planLoop({ reason: 'r', check: 'c', maxChecks: 0 }, NOW)).toThrow('maxChecks')
  })
})

describe('nextCheckAt', () => {
  const loop = { maxChecks: 8, deadlineAt: later(30 * 24 * HOUR) }

  test('waits longer after each unanswered check, then daily', () => {
    expect(BACKOFF_MS).toEqual([15 * MIN, HOUR, 4 * HOUR, 24 * HOUR])
    expect(nextCheckAt({ ...loop, checks: 1 }, NOW)).toEqual(later(15 * MIN))
    expect(nextCheckAt({ ...loop, checks: 2 }, NOW)).toEqual(later(HOUR))
    expect(nextCheckAt({ ...loop, checks: 3 }, NOW)).toEqual(later(4 * HOUR))
    expect(nextCheckAt({ ...loop, checks: 4 }, NOW)).toEqual(later(24 * HOUR))
    expect(nextCheckAt({ ...loop, checks: 7 }, NOW)).toEqual(later(24 * HOUR))
  })

  test('stops after the last check or at the deadline, and never passes it', () => {
    expect(nextCheckAt({ ...loop, checks: 8 }, NOW)).toBeNull()
    expect(nextCheckAt({ checks: 1, maxChecks: 8, deadlineAt: NOW }, NOW)).toBeNull()
    expect(nextCheckAt({ checks: 4, maxChecks: 8, deadlineAt: later(HOUR) }, NOW)).toEqual(
      later(HOUR),
    )
  })
})

test('the last check is the final one allowed or the one on the deadline', () => {
  const deadlineAt = later(HOUR)

  expect(isLastCheck({ checks: 7, maxChecks: 8, deadlineAt }, NOW)).toBe(true)
  expect(isLastCheck({ checks: 1, maxChecks: 8, deadlineAt }, deadlineAt)).toBe(true)
  expect(isLastCheck({ checks: 1, maxChecks: 8, deadlineAt }, NOW)).toBe(false)
})

test('an active loop checked three times without being settled looks forgotten', () => {
  expect(isForgotten({ status: 'active', checks: 2 })).toBe(false)
  expect(isForgotten({ status: 'active', checks: 3 })).toBe(true)
  expect(isForgotten({ status: 'resolved', checks: 9 })).toBe(false)
})

describe('checkPrompt', () => {
  const base = {
    id: 'abc',
    reason: 'Wait for the merge',
    check: 'Is PR 12 merged?',
    checks: 0,
    maxChecks: 3,
    deadlineAt: later(24 * HOUR),
    at: later(15 * MIN),
  }

  test('names the loop, the check and how to settle it, and grants nothing', () => {
    const text = checkPrompt(base)

    expect(text).toContain('Loop abc, check 1 of at most 3')
    expect(text).toContain('Is PR 12 merged?')
    expect(text).toContain('loop_resolve')
    expect(text).toContain('approves nothing new')
    expect(text).toContain('about 15 minute(s)')
  })

  test('the last check asks to give up and tell the person', () => {
    const text = checkPrompt({ ...base, checks: 2 })

    expect(text).toContain('This is the last check')
    expect(text).toContain('gave_up')
  })

  test('fits a reminder with the longest reason and check', () => {
    expect(
      checkPrompt({ ...base, reason: 'r'.repeat(200), check: 'c'.repeat(1000) }).length,
    ).toBeLessThanOrEqual(2000)
  })
})
