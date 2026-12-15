import { describe, expect, test } from 'bun:test'

import {
  nextUtcMidnight,
  nextUtcMonday,
  nextUtcMonth,
  normalizeOpenRouterUsage,
  OPENROUTER_BUDGET_WINDOW,
  OPENROUTER_FREE_DAILY_WINDOW,
  openRouterResetAt,
} from './runtime-quota-openrouter'

import type { RuntimeInstance } from './runtime-instances'

const fetchedAt = '2026-12-15T14:30:00.000Z'
const opencode: RuntimeInstance = {
  id: 'local_u1_d1_opencode',
  provider: 'opencode',
  label: 'OpenCode',
  status: 'active',
  kind: 'local',
  createdAt: fetchedAt,
}
const read = (data: unknown, at = fetchedAt) => normalizeOpenRouterUsage(opencode, { data }, at)
const budget = (data: unknown) =>
  read(data).windows.find((window) => window.id === OPENROUTER_BUDGET_WINDOW)
const daily = (data: unknown) =>
  read(data).windows.find((window) => window.id === OPENROUTER_FREE_DAILY_WINDOW)

describe('key budget', () => {
  test('the reported remaining wins over lifetime spending', () => {
    const quota = read({
      limit: 100,
      limit_remaining: 74.5,
      limit_reset: 'monthly',
      usage: 125.5,
      usage_monthly: 25.5,
      include_byok_in_limit: false,
    })

    expect(quota).toMatchObject({
      runtimeId: opencode.id,
      provider: 'opencode',
      source: 'openrouter',
      fetchedAt,
      available: true,
      plan: 'OpenRouter',
    })
    expect(quota.windows).toEqual([
      {
        id: OPENROUTER_BUDGET_WINDOW,
        label: 'Key budget',
        usedPercent: 25.5,
        limitUsd: 100,
        remainingUsd: 74.5,
        resetsAt: '2027-01-01T00:00:00.000Z',
      },
    ])
  })

  test.each([
    [100, 75, 25, 75],
    [100, 100, 0, 100],
    [100, 0, 100, 0],
    [100, -5, 100, 0],
    [100, 110, 0, 100],
    [3, 2, 33.3, 2],
    [0.5, 0.125, 75, 0.125],
  ])('limit %p with %p remaining is %p%% used', (limit, remaining, used, left) => {
    expect(budget({ limit, limit_remaining: remaining })).toMatchObject({
      usedPercent: used,
      remainingUsd: left,
      limitUsd: limit,
    })
  })

  test('a sub-cent balance stays above zero', () => {
    expect(budget({ limit: 10, limit_remaining: 0.004 })?.remainingUsd).toBeCloseTo(0.004, 6)
  })

  test.each([null, 0, -10, '100', Number.POSITIVE_INFINITY, Number.NaN, undefined])(
    'no window without a usable cap (%p)',
    (limit) => {
      expect(budget({ limit, limit_remaining: 5, usage: 1 })).toBeUndefined()
    },
  )

  test('a numeric string is not a remaining balance', () => {
    expect(budget({ limit: 10, limit_remaining: '5' })).toBeUndefined()
  })

  test('without a remaining figure, the period spending counts', () => {
    expect(
      budget({
        limit: 50,
        limit_remaining: null,
        limit_reset: 'monthly',
        usage: 400,
        usage_monthly: 20,
        include_byok_in_limit: false,
      }),
    ).toMatchObject({ usedPercent: 40, remainingUsd: 30, resetsAt: '2027-01-01T00:00:00.000Z' })
  })

  test('a cap that never resets counts lifetime spending', () => {
    expect(
      budget({ limit: 20, limit_reset: null, usage: 5, include_byok_in_limit: false }),
    ).toMatchObject({ usedPercent: 25, remainingUsd: 15, resetsAt: null })
  })

  test('BYOK spending counts only when the cap includes it', () => {
    const data = {
      limit: 10,
      limit_reset: 'daily',
      usage_daily: 2,
      byok_usage_daily: 3,
    }

    expect(budget({ ...data, include_byok_in_limit: true })).toMatchObject({
      usedPercent: 50,
      remainingUsd: 5,
      resetsAt: '2026-12-16T00:00:00.000Z',
    })
    expect(budget({ ...data, include_byok_in_limit: false })).toMatchObject({
      usedPercent: 20,
      remainingUsd: 8,
    })
  })

  test('an unreliable fallback is left out', () => {
    // BYOK counted but not reported.
    expect(
      budget({ limit: 10, limit_reset: 'weekly', usage_weekly: 1, include_byok_in_limit: true }),
    ).toBeUndefined()
    // The counting policy is unknown.
    expect(budget({ limit: 10, limit_reset: 'weekly', usage_weekly: 1 })).toBeUndefined()
    // The period is unknown: lifetime spending is not assumed.
    expect(budget({ limit: 10, usage: 1, include_byok_in_limit: false })).toBeUndefined()
    // Negative or endless spending.
    expect(
      budget({ limit: 10, limit_reset: null, usage: -1, include_byok_in_limit: false }),
    ).toBeUndefined()
  })
})

describe('free-model requests', () => {
  test('the reported counters make the daily window', () => {
    expect(daily({ free_model_daily_requests: { limit: 50, used: 12, remaining: 38 } })).toEqual({
      id: OPENROUTER_FREE_DAILY_WINDOW,
      label: 'Free models · Daily',
      usedPercent: 24,
      limitRequests: 50,
      remainingRequests: 38,
      resetsAt: '2026-12-16T00:00:00.000Z',
    })
    expect(
      daily({ free_model_daily_requests: { limit: 1000, used: 12, remaining: 988 } }),
    ).toMatchObject({ usedPercent: 1.2, remainingRequests: 988, limitRequests: 1000 })
  })

  test.each([
    [{ limit: 50, remaining: 50 }, 0, 50],
    [{ limit: 50, remaining: 0 }, 100, 0],
    [{ limit: 50, used: 10 }, 20, 40],
    [{ limit: 50, used: 70 }, 100, 0],
    [{ limit: 50, remaining: 80 }, 0, 50],
    // Conflicting counters: the remaining one wins.
    [{ limit: 50, used: 1, remaining: 10 }, 80, 10],
    // An unusable remaining falls back to used.
    [{ limit: 50, used: 5, remaining: -1 }, 10, 45],
    [{ limit: 50, used: 5, remaining: 2.5 }, 10, 45],
  ])('%p is %p%% used', (counters, used, left) => {
    expect(daily({ free_model_daily_requests: counters })).toMatchObject({
      usedPercent: used,
      remainingRequests: left,
    })
  })

  test.each([
    { limit: 0, remaining: 0 },
    { limit: 50.5, remaining: 3 },
    { limit: -50, remaining: 3 },
    { limit: Number.MAX_SAFE_INTEGER + 2, remaining: 3 },
    { limit: 50 },
    { limit: 50, used: -1 },
    { limit: 50, used: 1.5 },
    null,
    'fifty',
  ])('no window from %p', (counters) => {
    expect(daily({ free_model_daily_requests: counters })).toBeUndefined()
  })

  test('the tier, the per-minute limit and dollars spent today never make a request window', () => {
    const quota = read({
      is_free_tier: true,
      usage_daily: 0.4,
      rate_limit: { requests: 20, interval: '1m' },
    })

    expect(quota).toMatchObject({
      available: false,
      reason: 'No usage windows reported',
      source: 'openrouter',
      windows: [],
    })
  })

  test('a paying account counts what OpenRouter reports, not what its tier implies', () => {
    expect(
      daily({ is_free_tier: false, free_model_daily_requests: { limit: 50, remaining: 49 } }),
    ).toMatchObject({ limitRequests: 50, remainingRequests: 49 })
  })
})

describe('partial and malformed responses', () => {
  test.each([
    [undefined],
    [null],
    [{}],
    [[]],
    [{ data: null }],
    [{ error: { message: 'Example' } }],
    ['x'],
  ])('%p is unrecognized', (body: unknown) => {
    expect(normalizeOpenRouterUsage(opencode, body, fetchedAt)).toMatchObject({
      available: false,
      reason: 'Unrecognized usage response',
      source: 'openrouter',
      windows: [],
    })
  })

  test('an empty data object has no windows', () => {
    expect(read({})).toMatchObject({ available: false, reason: 'No usage windows reported' })
  })

  test('each window stands on its own', () => {
    expect(
      read({ limit: 10, limit_remaining: 5, free_model_daily_requests: { limit: 'x' } }).windows,
    ).toHaveLength(1)
    expect(
      read({ limit: 'x', limit_remaining: 5, free_model_daily_requests: { limit: 50, used: 1 } })
        .windows,
    ).toEqual([expect.objectContaining({ id: OPENROUTER_FREE_DAILY_WINDOW })])
  })

  test('both windows, budget first', () => {
    expect(
      read({
        limit: 100,
        limit_remaining: 74.5,
        limit_reset: 'monthly',
        free_model_daily_requests: { limit: 1000, used: 12, remaining: 988 },
        label: 'sk-or-v1-abc…',
        nested: { deep: { deeper: [1] } },
      }).windows.map((window) => window.id),
    ).toEqual([OPENROUTER_BUDGET_WINDOW, OPENROUTER_FREE_DAILY_WINDOW])
  })

  test('nothing beyond the windows is copied, and the input is left alone', () => {
    const body = Object.freeze({
      data: Object.freeze({
        label: 'personal',
        limit: 1e300,
        limit_remaining: 1e299,
        free_model_daily_requests: Object.freeze({ limit: 50, remaining: 1 }),
      }),
    })
    const quota = normalizeOpenRouterUsage(opencode, body, fetchedAt)

    expect(JSON.stringify(quota)).not.toContain('personal')
    expect(quota.windows[0]).toMatchObject({ usedPercent: 90, remainingUsd: 1e299 })
    expect(new Set(Object.keys(quota))).toEqual(
      new Set(['available', 'fetchedAt', 'plan', 'provider', 'runtimeId', 'source', 'windows']),
    )
  })

  test('the same reading polled again resets at the same instant', () => {
    const data = { free_model_daily_requests: { limit: 50, remaining: 5 } }

    expect(read(data)).toEqual(read(data))
  })

  test('an unreadable read time leaves the reset unknown without throwing', () => {
    const quota = read(
      { limit: 10, limit_remaining: 5, free_model_daily_requests: { limit: 5, used: 1 } },
      'not a date',
    )

    expect(quota.windows.map((window) => window.resetsAt)).toEqual([null, null])
  })
})

describe('reset calendar', () => {
  test.each([
    ['2026-12-15T14:30:00Z', 'daily', '2026-12-16T00:00:00.000Z'],
    ['2026-12-15T14:30:00Z', 'weekly', '2026-12-21T00:00:00.000Z'],
    ['2026-12-15T14:30:00Z', 'monthly', '2027-01-01T00:00:00.000Z'],
    ['2026-12-21T00:00:00Z', 'weekly', '2026-12-28T00:00:00.000Z'],
    ['2026-12-20T23:59:59Z', 'weekly', '2026-12-21T00:00:00.000Z'],
    ['2026-12-31T23:00:00Z', 'monthly', '2027-01-01T00:00:00.000Z'],
    ['2028-02-28T10:00:00Z', 'daily', '2028-02-29T00:00:00.000Z'],
    ['2028-02-29T10:00:00Z', 'monthly', '2028-03-01T00:00:00.000Z'],
    ['2026-01-31T10:00:00Z', 'monthly', '2026-02-01T00:00:00.000Z'],
    // A US daylight-saving change does not move a UTC midnight.
    ['2026-03-08T06:30:00Z', 'daily', '2026-03-09T00:00:00.000Z'],
    ['2026-11-01T05:30:00Z', 'daily', '2026-11-02T00:00:00.000Z'],
    // Read at the start of a period: the next one.
    ['2026-12-16T00:00:00Z', 'daily', '2026-12-17T00:00:00.000Z'],
    ['2027-01-01T00:00:00Z', 'monthly', '2027-02-01T00:00:00.000Z'],
  ] as const)('%s, %s → %s', (at, reset, expected) => {
    expect(openRouterResetAt(reset, at)).toBe(expected)
  })

  test('a lifetime or unknown period never resets', () => {
    expect(openRouterResetAt(null, fetchedAt)).toBeNull()
    expect(openRouterResetAt(undefined, fetchedAt)).toBeNull()
    expect(openRouterResetAt('daily', 'garbage')).toBeNull()
  })

  test('each helper moves strictly forward', () => {
    const at = new Date('2026-12-14T00:00:00Z')

    expect(nextUtcMidnight(at).toISOString()).toBe('2026-12-15T00:00:00.000Z')
    expect(nextUtcMonday(at).toISOString()).toBe('2026-12-21T00:00:00.000Z')
    expect(nextUtcMonth(at).toISOString()).toBe('2027-01-01T00:00:00.000Z')
  })
})
