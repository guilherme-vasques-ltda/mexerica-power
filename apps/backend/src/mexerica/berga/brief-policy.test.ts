import { describe, expect, test } from 'bun:test'

import {
  DEFAULT_PREFERENCES,
  daysBetween,
  digestEveryDays,
  inQuietHours,
  localDay,
  mailCategory,
  mayInterrupt,
  meetingPhase,
  parseBriefUpdate,
  summaryPace,
} from './brief-policy'

const prefs = { ...DEFAULT_PREFERENCES, timeZone: 'America/Sao_Paulo' }
// 23:30 in São Paulo (UTC-3).
const lateNight = new Date('2026-12-12T02:30:00Z')
const afternoon = new Date('2026-12-11T17:00:00Z')

describe('BERGA brief rules', () => {
  test('quiet hours across midnight follow the person’s time zone', () => {
    expect(inQuietHours(prefs, lateNight)).toBe(true)
    expect(inQuietHours(prefs, afternoon)).toBe(false)
    expect(inQuietHours({ ...prefs, timeZone: 'Asia/Tokyo' }, lateNight)).toBe(false)
    expect(inQuietHours({ ...prefs, quietStart: 600, quietEnd: 600 }, lateNight)).toBe(false)
    expect(inQuietHours({ ...prefs, quietStart: 13 * 60, quietEnd: 15 * 60 }, afternoon)).toBe(true)
  })

  test('focus and quiet hours both hold interruptions', () => {
    expect(mayInterrupt(prefs, afternoon)).toBe(true)
    expect(mayInterrupt({ ...prefs, focus: true }, afternoon)).toBe(false)
    expect(mayInterrupt(prefs, lateNight)).toBe(false)
  })

  test('a silence holds interruptions too, and its end leaves focus as it was', () => {
    const silencedUntil = new Date(afternoon.getTime() + 3_600_000).toISOString()
    const after = new Date(afternoon.getTime() + 3_600_000)
    const focused = { ...prefs, focus: true }

    expect(mayInterrupt(prefs, afternoon, silencedUntil)).toBe(false)
    expect(mayInterrupt(focused, afternoon, silencedUntil)).toBe(false)
    expect(mayInterrupt(prefs, after, silencedUntil)).toBe(true)
    expect(mayInterrupt(focused, after, silencedUntil)).toBe(false)
  })

  test('the local day is the person’s, not the server’s', () => {
    expect(localDay(lateNight, 'America/Sao_Paulo')).toBe('2026-12-11')
    expect(localDay(lateNight, 'UTC')).toBe('2026-12-12')
    expect(daysBetween('2026-12-11', '2026-12-14')).toBe(3)
  })

  test('ignored summaries stretch the cadence up to a week', () => {
    expect([0, 1, 2, 3, 4, 9].map(digestEveryDays)).toEqual([1, 1, 2, 4, 7, 7])
  })

  test('the pace knows the next step before it is taken, and a daily choice has none', () => {
    expect([0, 1, 2, 3, 4].map((ignored) => summaryPace(ignored, false))).toEqual([
      { everyDays: 1, next: 1 },
      { everyDays: 1, next: 2 },
      { everyDays: 2, next: 4 },
      { everyDays: 4, next: 7 },
      { everyDays: 7, next: 7 },
    ])
    expect(summaryPace(9, true)).toEqual({ everyDays: 1, next: 1 })
  })

  test('a meeting is imminent from four minutes and silent once started', () => {
    const start = new Date('2026-12-11T17:15:00Z')

    expect(meetingPhase(start, afternoon)).toBe('soon')
    expect(meetingPhase(start, new Date('2026-12-11T17:11:00Z'))).toBe('imminent')
    expect(meetingPhase(start, start)).toBe('started')
  })

  test('updates are strict', () => {
    expect(parseBriefUpdate({ dismissId: 'digest.2026-12-11' })).toEqual({
      dismissId: 'digest.2026-12-11',
    })
    expect(parseBriefUpdate({ preferences: { calendar: true, quietStart: 0 } })).toEqual({
      preferences: { calendar: true, quietStart: 0 },
    })
    for (const bad of [
      null,
      {},
      { dismissId: 'a', preferences: { focus: true } },
      { dismissId: '' },
      { dismissId: 'a b' },
      { preferences: {} },
      { preferences: { calendar: 'yes' } },
      { preferences: { quietStart: 1440 } },
      { preferences: { quietEnd: 1.5 } },
      { preferences: { timeZone: 'Mars/Olympus' } },
      { preferences: { slack: true } },
      { dismissId: 'a', extra: 1 },
    ]) {
      expect(() => parseBriefUpdate(bad)).toThrow()
    }
  })
})

describe('mail category from the Trigger’s own query', () => {
  test('only explicit positive subject terms count', () => {
    expect(mailCategory('subject:fatura')).toBe('invoice')
    expect(mailCategory('from:loja@x.com subject:"Fatura"')).toBe('invoice')
    expect(mailCategory('subject:renovação')).toBe('renewal')
    expect(mailCategory('subject:renovacao subject:fatura')).toBe('renewal')
    for (const query of [
      undefined,
      '',
      'fatura',
      '-subject:fatura',
      'NOT subject:fatura',
      'subject:fatura OR from:x@y.com',
      '{subject:fatura from:x@y.com}',
      '(subject:fatura)',
      'subject:faturamento',
      // Conservative: only a phrase that starts with the word is read.
      'subject:"minha fatura"',
    ])
      expect(mailCategory(query)).toBeNull()
  })
})
