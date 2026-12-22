import { describe, expect, test } from 'bun:test'

import { dayBefore, decideSpike } from './decide'

import type { UsageDay } from './decide'

const RULE = { days: 7, minDaysUsed: 3, factor: 3, floorUsd: 5, floorTokens: 1000 }
const TODAY = '2026-12-22'
const cost = (day: string, costUsd: number): UsageDay => ({ day, tokens: 100, costUsd })
const volume = (day: string, tokens: number): UsageDay => ({ day, tokens })
const decide = (days: UsageDay[], today = TODAY) => decideSpike(days, today, RULE)

describe('decideSpike', () => {
  test('tells at exactly three times the average, and gives the numbers', () => {
    const days = [cost('2026-12-19', 2), cost('2026-12-20', 2), cost('2026-12-21', 2)]

    expect(decide([...days, cost(TODAY, 6)])).toEqual({
      unit: 'cost',
      multiple: 3,
      average: 2,
      today: 6,
    })
    expect(decide([...days, cost(TODAY, 5.99)])).toBeNull()
    expect(decide([...days, cost(TODAY, 7.4)])?.multiple).toBeCloseTo(3.7, 9)
  })

  test('three times is not lost to rounding', () => {
    const days = ['2026-12-19', '2026-12-20', '2026-12-21'].map((day) => cost(day, 1.7))

    expect(decide([...days, cost(TODAY, 5.1)])?.multiple).toBe(3)
  })

  test('needs three used days, and days without use do not lower the average', () => {
    const two = [cost('2026-12-20', 2), cost('2026-12-21', 2)]

    expect(decide([...two, cost(TODAY, 50)])).toBeNull()
    const idle = { day: '2026-12-19', tokens: 0, costUsd: 0 }

    expect(decide([idle, ...two, cost(TODAY, 50)])).toBeNull()
    expect(decide([idle, cost('2026-12-18', 2), ...two, cost(TODAY, 8)])?.average).toBe(2)
  })

  test('a small day stays quiet whatever the multiple', () => {
    const days = ['2026-12-19', '2026-12-20', '2026-12-21'].map((day) => cost(day, 0.1))

    expect(decide([...days, cost(TODAY, 4.9)])).toBeNull()
    expect(decide([...days, cost(TODAY, 5)])?.multiple).toBe(50)
  })

  test('only the seven days before count, across a month and after time away', () => {
    const early = ['2026-12-28', '2026-12-30', '2026-12-31'].map((day) => cost(day, 2))

    expect(decide([...early, cost('2027-01-01', 9)], '2027-01-01')?.multiple).toBe(4.5)
    // Back from two weeks away: nothing recent to compare with.
    expect(decide([...early, cost('2027-01-14', 90)], '2027-01-14')).toBeNull()
    // The eighth day back is out.
    expect(
      decide([cost('2026-12-14', 2), cost('2026-12-20', 2), cost('2026-12-21', 2), cost(TODAY, 9)]),
    ).toBeNull()
  })

  test('one day without a price compares every day by volume, never mixing', () => {
    const days = [cost('2026-12-19', 1), volume('2026-12-20', 1000), cost('2026-12-21', 1)]

    expect(decide([...days, { day: TODAY, tokens: 4000, costUsd: 90 }])).toEqual({
      unit: 'tokens',
      multiple: 10,
      average: 400,
      today: 4000,
    })
    expect(decide([...days, { day: TODAY, tokens: 500, costUsd: 90 }])).toBeNull()
  })

  test('a day without a price outside the window does not change the unit', () => {
    const days = ['2026-12-19', '2026-12-20', '2026-12-21'].map((day) => cost(day, 2))

    expect(decide([volume('2026-12-10', 5), ...days, cost(TODAY, 9)])?.unit).toBe('cost')
  })

  test('nothing reported stays quiet', () => {
    expect(decide([])).toBeNull()
    expect(decide([cost('2026-12-21', 2)])).toBeNull()
  })
})

test('dayBefore crosses months and leap years', () => {
  expect(dayBefore('2027-01-03', 7)).toBe('2026-12-27')
  expect(dayBefore('2028-03-01', 1)).toBe('2028-02-29')
})
