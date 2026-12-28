import { describe, expect, test } from 'bun:test'

import {
  DEFAULT_UNREAD_PAUSE_DAYS,
  DEFAULT_UNREAD_PAUSE_LIMIT,
  lateDueAt,
} from './autopilot-guards-policy'
import { scanDueAutopilot } from './autopilot-scheduler'
import {
  isRestrictiveKillSwitchPatch,
  parseAutopilotSettingsPatch,
  toSettingsView,
} from './autopilot-settings'
import { DEFAULT_PREFERENCES } from './brief-policy'

import type { SchedulerDeps } from './autopilot-scheduler'
import type { FinishClaimInput } from './autopilot-scheduler-store'
import type { AutopilotSettingsDoc } from './autopilot-settings'

const now = new Date('2026-12-22T14:00:00Z')
const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000)

const account = (extra: Partial<AutopilotSettingsDoc> = {}): AutopilotSettingsDoc => ({
  teamId: 'team-1',
  userId: 'user-1',
  scheduleEnabled: true,
  paused: false,
  intervalMinutes: 30,
  dailyScanLimit: 8,
  locale: 'pt-BR',
  scansToday: 0,
  revision: 1,
  updatedAt: now,
  ...extra,
})

async function runRound(
  doc: AutopilotSettingsDoc,
  extra: Partial<SchedulerDeps> = {},
): Promise<{ scans: number; finished: FinishClaimInput[] }> {
  const queue = [{ account: doc, scanLeaseId: 'lease' }]
  const finished: FinishClaimInput[] = []
  let scans = 0

  await scanDueAutopilot({
    now: () => now,
    isShuttingDown: () => false,
    claimDue: () => Promise.resolve(queue.shift() ?? null),
    checkMembership: () => Promise.resolve('active'),
    readBriefPrefs: () => Promise.resolve({ ...DEFAULT_PREFERENCES }),
    pauseIfUnread: () => Promise.resolve(false),
    runDiagnostic: () => {
      scans += 1

      return Promise.resolve({ checked: 1, created: 0, failed: 0 })
    },
    finishClaim: (input) => {
      finished.push(input)

      return Promise.resolve()
    },
    ...extra,
  })

  return { scans, finished }
}

describe('late rounds', () => {
  test('a round is late only after a whole interval of the member’s own schedule', () => {
    expect(lateDueAt(account({ scanDueAt: minutesAgo(29) }), now)).toBeUndefined()
    expect(lateDueAt(account({ scanDueAt: minutesAgo(30) }), now)).toEqual(minutesAgo(30))
    expect(
      lateDueAt(account({ intervalMinutes: 120, scanDueAt: minutesAgo(60) }), now),
    ).toBeUndefined()
    expect(lateDueAt(account(), now)).toBeUndefined()
  })

  test('ten hours behind runs one round, marked with its first due time', async () => {
    const { scans, finished } = await runRound(account({ scanDueAt: minutesAgo(600) }))

    expect(scans).toBe(1)
    expect(finished).toHaveLength(1)
    expect(finished[0]).toMatchObject({
      lateDueAt: minutesAgo(600),
      nextScanAt: new Date(now.getTime() + 30 * 60_000),
    })
  })
})

describe('unread pause', () => {
  test('a paused round spends nothing and schedules nothing', async () => {
    const { scans, finished } = await runRound(account(), {
      pauseIfUnread: () => Promise.resolve(true),
    })

    expect(scans).toBe(0)
    expect(finished).toEqual([])
  })

  test('quiet hours and focus never pause: nobody is expected to read then', async () => {
    let asked = 0

    await runRound(account(), {
      readBriefPrefs: () => Promise.resolve({ ...DEFAULT_PREFERENCES, focus: true }),
      pauseIfUnread: () => {
        asked += 1

        return Promise.resolve(true)
      },
    })
    expect(asked).toBe(0)
  })

  test('limits are configurable, bounded, and never travel with a kill switch', () => {
    expect(
      parseAutopilotSettingsPatch({ revision: 1, unreadPauseLimit: 0, unreadPauseDays: 7 }),
    ).toEqual({ revision: 1, unreadPauseLimit: 0, unreadPauseDays: 7 })
    for (const bad of [{ unreadPauseLimit: 1 }, { unreadPauseLimit: -3 }, { unreadPauseDays: 2 }])
      expect(() => parseAutopilotSettingsPatch({ revision: 1, ...bad })).toThrow()
    expect(isRestrictiveKillSwitchPatch({ revision: 1, paused: true, unreadPauseLimit: 5 })).toBe(
      false,
    )
  })

  test('the view announces the limits, and a reason only for the server’s own pause', () => {
    const view = (extra: Partial<AutopilotSettingsDoc>) =>
      toSettingsView(account(extra), DEFAULT_PREFERENCES, now)

    expect(view({})).toMatchObject({
      unreadPauseLimit: DEFAULT_UNREAD_PAUSE_LIMIT,
      unreadPauseDays: DEFAULT_UNREAD_PAUSE_DAYS,
    })
    expect(view({ paused: true })).not.toHaveProperty('pausedReason')
    expect(
      view({ paused: true, pausedReason: 'unread_notices', pausedAt: now, pausedUnread: 5 }),
    ).toMatchObject({
      pausedReason: 'unread_notices',
      pausedAt: now.toISOString(),
      pausedUnread: 5,
    })
  })
})
