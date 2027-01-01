// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'

import { nextNight, previousDay } from './dreaming'

test('the previous local day can have 23 or 25 hours', () => {
  const zone = 'America/New_York'

  for (const [start, end] of [
    ['2026-03-08T05:00:00Z', '2026-03-09T04:00:00Z'],
    ['2026-11-01T04:00:00Z', '2026-11-02T05:00:00Z'],
  ] as const) {
    expect(nextNight(new Date(start), zone)).toEqual(new Date(end))
    expect(previousDay(new Date(end), zone)).toEqual({
      start: new Date(start),
      end: new Date(end),
      day: start.slice(0, 10),
    })
  }
})

test('the nightly cutoff follows the person even across the UTC year boundary', () => {
  const zone = 'America/Sao_Paulo'
  const now = new Date('2027-01-01T02:59:59Z')

  expect(nextNight(now, zone)).toEqual(new Date('2027-01-01T03:00:00Z'))
  expect(previousDay(now, zone).day).toBe('2026-12-30')
})

test('a late worker still picks the whole previous day near a fall-back midnight', () => {
  const zone = 'America/New_York'

  expect(previousDay(new Date('2026-11-02T04:30:00Z'), zone)).toMatchObject({
    day: '2026-10-31',
    start: new Date('2026-10-31T04:00:00Z'),
    end: new Date('2026-11-01T04:00:00Z'),
  })
  expect(previousDay(new Date('2026-11-03T04:30:00Z'), zone)).toMatchObject({
    day: '2026-11-01',
    start: new Date('2026-11-01T04:00:00Z'),
    end: new Date('2026-11-02T05:00:00Z'),
  })
})
