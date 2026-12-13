// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import { nextSkipScanAt, toSettingsView } from './autopilot-settings-policy'
import { DEFAULT_PREFERENCES, inQuietHours, localDay, MINUTE } from './brief-policy'

import type { AutopilotSettingsDoc } from './autopilot-settings-policy'

const newYork = 'America/New_York'
const saoPaulo = 'America/Sao_Paulo'
const kiritimati = 'Pacific/Kiritimati'

describe('local scheduler boundaries', () => {
  test.each([
    [kiritimati, '2026-12-13T09:59Z', '2026-12-13T10:01Z'],
    [saoPaulo, '2026-12-14T02:59Z', '2026-12-14T03:01Z'],
    [newYork, '2026-03-08T05:30Z', '2026-03-09T04:01Z'],
    [newYork, '2026-11-01T04:30Z', '2026-11-02T05:01Z'],
  ])('daily limit in %s from %s resets at local midnight', (timeZone, start, expected) => {
    const prefs = { ...DEFAULT_PREFERENCES, timeZone }
    const now = new Date(start)
    const scansDay = localDay(now, timeZone)
    const next = nextSkipScanAt('daily_limit', prefs, 15, now, scansDay)
    const doc: AutopilotSettingsDoc = {
      teamId: 't',
      userId: 'u',
      scheduleEnabled: true,
      paused: false,
      dailyScanLimit: 1,
      intervalMinutes: 15,
      scansDay,
      scansToday: 1,
      revision: 1,
      locale: 'en',
      updatedAt: now,
    }

    expect(next).toEqual(new Date(expected))
    expect(
      toSettingsView(doc, prefs, new Date(next.getTime() - MINUTE - 1)).scansRemainingToday,
    ).toBe(0)
    expect(toSettingsView(doc, prefs, new Date(next.getTime() - MINUTE)).scansRemainingToday).toBe(
      1,
    )
  })

  test.each([
    [kiritimati, '2026-12-13T08:00Z', 1320, 480, '2026-12-13T18:01Z'],
    [saoPaulo, '2026-12-13T15:00Z', 720, 780, '2026-12-13T16:01Z'],
    [newYork, '2026-03-08T04:30Z', 1320, 480, '2026-03-08T12:01Z'],
    [newYork, '2026-11-01T03:30Z', 1320, 480, '2026-11-01T13:01Z'],
    // Nonexistent 02:30, both occurrences of 01:30, and a quiet window interrupted by rollback.
    [newYork, '2026-03-08T06:45Z', 60, 150, '2026-03-08T07:01Z'],
    [newYork, '2026-11-01T05:10Z', 60, 90, '2026-11-01T05:31Z'],
    [newYork, '2026-11-01T06:10Z', 60, 90, '2026-11-01T06:31Z'],
    [newYork, '2026-11-01T05:45Z', 100, 140, '2026-11-01T06:01Z'],
    // One free minute per day. The usual one-minute margin would miss it entirely.
    [saoPaulo, '2026-12-13T15:00Z', 781, 780, '2026-12-13T16:00Z'],
  ] as const)(
    'quiet hours in %s from %s (%i to %i)',
    (timeZone, start, quietStart, quietEnd, expected) => {
      const prefs = { ...DEFAULT_PREFERENCES, timeZone, quietStart, quietEnd }
      const now = new Date(start)
      const next = nextSkipScanAt('quiet_hours', prefs, 120, now, localDay(now, timeZone))

      expect(inQuietHours(prefs, now)).toBe(true)
      expect(next).toEqual(new Date(expected))
      expect(inQuietHours(prefs, next)).toBe(false)
      expect(next.getTime()).toBeGreaterThan(now.getTime())
    },
  )

  test('quiet start is inclusive, end exclusive and equal endpoints disable silence', () => {
    const prefs = { ...DEFAULT_PREFERENCES, quietStart: 720, quietEnd: 780 }
    const noon = new Date('2026-12-13T15:00Z')

    expect(toSettingsView(null, prefs, noon).quietNow).toBe(true)
    expect(toSettingsView(null, prefs, new Date('2026-12-13T16:00Z')).quietNow).toBe(false)
    expect(toSettingsView(null, { ...prefs, quietEnd: 720 }, noon).quietNow).toBe(false)
  })
})
