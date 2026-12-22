import { describe, expect, test } from 'bun:test'

import {
  checkState,
  DEFAULT_SHELF_LIFE_DAYS,
  freshnessRatio,
  isProtectedMemory,
  memoryFreshness,
  memoryShelfLifeDays,
} from './freshness'

const NOW = new Date('2026-12-19T12:00:00Z')
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000)

describe('memory default shelf life', () => {
  test('uses 90/30/14 days for fact/artifact/episode by default', () => {
    expect(DEFAULT_SHELF_LIFE_DAYS).toEqual({ fact: 90, artifact: 30, episode: 14 })
    expect(memoryShelfLifeDays({ type: 'fact' })).toBe(90)
    expect(memoryShelfLifeDays({ type: 'artifact' })).toBe(30)
    expect(memoryShelfLifeDays({ type: 'episode' })).toBe(14)
  })

  test('never expires pinned profile slots or preference/rule/policy categories', () => {
    expect(memoryShelfLifeDays({ type: 'fact', profileSlot: 0 })).toBeNull()
    expect(memoryShelfLifeDays({ type: 'episode', categories: ['Preferência'] })).toBeNull()
    expect(memoryShelfLifeDays({ type: 'artifact', categories: ['rule'] })).toBeNull()
    expect(memoryShelfLifeDays({ type: 'fact', categories: ['Políticas'] })).toBeNull()
    expect(
      memoryFreshness(
        { type: 'episode', categories: ['preference'], updatedAt: daysAgo(400) },
        NOW,
      ),
    ).toEqual({ stale: false, staleAfterDays: null })
  })

  test('protects profile slots, including the first, and folded categories', () => {
    expect(isProtectedMemory({ profileSlot: 0 })).toBe(true)
    expect(isProtectedMemory({ categories: ['projeto', ' REGRAS '] })).toBe(true)
    expect(isProtectedMemory({ categories: ['Preferência'], profileSlot: null })).toBe(true)
    expect(isProtectedMemory({ categories: ['projeto'], profileSlot: null })).toBe(false)
    expect(isProtectedMemory({})).toBe(false)
  })

  test('flags records strictly past their shelf life and respects lastVerifiedAt', () => {
    expect(memoryFreshness({ type: 'episode', updatedAt: daysAgo(14) }, NOW)).toEqual({
      stale: false,
      staleAfterDays: 14,
    })
    expect(memoryFreshness({ type: 'episode', updatedAt: daysAgo(15) }, NOW)).toEqual({
      stale: true,
      staleAfterDays: 14,
    })
    expect(
      memoryFreshness(
        { type: 'artifact', updatedAt: daysAgo(60), lastVerifiedAt: daysAgo(5) },
        NOW,
      ),
    ).toEqual({ stale: false, staleAfterDays: 30 })
    expect(memoryFreshness({ type: 'fact', updatedAt: daysAgo(91) }, NOW)).toEqual({
      stale: true,
      staleAfterDays: 90,
    })
  })

  test('an edit after the last confirmation counts from the edit', () => {
    expect(
      memoryFreshness({ type: 'fact', updatedAt: daysAgo(1), lastVerifiedAt: daysAgo(100) }, NOW)
        .stale,
    ).toBe(false)
  })

  test('manual validUntil marks a record stale even when category never expires', () => {
    expect(
      memoryFreshness(
        {
          type: 'fact',
          categories: ['rule'],
          updatedAt: daysAgo(2),
          validUntil: daysAgo(1),
        },
        NOW,
      ),
    ).toEqual({ stale: true, staleAfterDays: null })
  })

  test('a future validity date replaces the default period', () => {
    expect(
      memoryFreshness({ type: 'fact', updatedAt: daysAgo(100), validUntil: daysAgo(-300) }, NOW),
    ).toEqual({ stale: false, staleAfterDays: 90 })
  })

  test('wrong feedback keeps a memory flagged as stale even if updated recently', () => {
    expect(
      memoryFreshness(
        {
          type: 'fact',
          categories: ['rule'],
          updatedAt: daysAgo(1),
          feedback: 'wrong',
        },
        NOW,
      ),
    ).toEqual({ stale: true, staleAfterDays: null })
  })

  test('the share of time left goes from 1 to 0, and is null without a period', () => {
    const ratio = (days: number, extra = {}) =>
      freshnessRatio({ type: 'fact', updatedAt: daysAgo(days), ...extra }, NOW)

    expect([0, 45, 90, 91].map((days) => ratio(days))).toEqual([1, 0.5, 0, 0])
    expect(ratio(-1)).toBe(1)
    expect(ratio(100, { lastVerifiedAt: daysAgo(9) })).toBeCloseTo(0.9)
    expect(ratio(400, { categories: ['Preferência'] })).toBeNull()
    expect(ratio(400, { profileSlot: 0 })).toBeNull()
    expect(ratio(1, { validUntil: daysAgo(1) })).toBe(0)
    expect(ratio(1, { feedback: 'wrong' })).toBe(0)
    expect(ratio(30, { validUntil: daysAgo(-10) })).toBe(0.25)
    expect(ratio(100, { validUntil: daysAgo(-300) })).toBe(0.75)
    expect(ratio(30, { categories: ['Regra'], validUntil: daysAgo(-10) })).toBe(0.25)
    expect(ratio(0, { validUntil: NOW })).toBe(0)
  })

  test('review lists: due now, due soon, and a fresh confirmation never asks again at once', () => {
    const state = (type: 'fact' | 'artifact' | 'episode', days: number, extra = {}) =>
      checkState({ type, updatedAt: daysAgo(days), ...extra }, NOW)

    expect([74, 80, 95].map((days) => state('fact', days))).toEqual([null, 'soon', 'stale'])
    expect([0, 14, 16, 31].map((days) => state('artifact', days))).toEqual([
      null,
      null,
      'soon',
      'stale',
    ])
    expect([0, 6, 8, 15].map((days) => state('episode', days))).toEqual([
      null,
      null,
      'soon',
      'stale',
    ])
    expect(state('fact', 200, { categories: ['Preferência'] })).toBeNull()
    expect(state('fact', 200, { profileSlot: 0 })).toBeNull()
    expect(state('fact', 200, { feedback: 'wrong' })).toBeNull()
    expect(state('fact', 200, { validUntil: daysAgo(1) })).toBeNull()
    expect(state('fact', 1, { validUntil: daysAgo(-14) })).toBe('soon')
    expect(state('fact', 1, { validUntil: daysAgo(-16) })).toBeNull()
    expect(state('fact', 200, { validUntil: daysAgo(-16) })).toBeNull()
    expect(state('fact', 80, { validUntil: daysAgo(-60) })).toBeNull()
    expect(state('fact', 200, { lastVerifiedAt: daysAgo(1) })).toBeNull()
  })
})
