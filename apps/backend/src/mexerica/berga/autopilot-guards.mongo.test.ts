import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'

import { BERGA_TEAM_DATA } from '../team-data/berga-data'

import { listBergaAttention } from './attention'
import { autopilotAudit, listAutopilotAudit, setupAutopilotAudit } from './autopilot-audit'
import { markNoticesRead, pauseForUnreadNotices } from './autopilot-guards'
import { listScheduleEvents } from './autopilot-schedule-events'
import { scanDueAutopilot } from './autopilot-scheduler'
import { claimDueAutopilotSchedule } from './autopilot-scheduler-store'
import {
  autopilotSettings,
  finishScheduledClaim,
  readAutopilotSettings,
  setupAutopilotSettings,
  updateAutopilotSettings,
} from './autopilot-settings'
import { autopilotProposals, setupAutopilot } from './autopilot-store'
import { DEFAULT_PREFERENCES } from './brief-policy'

import type { GateDeps } from './autopilot-gate'
import type { ClaimedSchedule } from './autopilot-scheduler-store'
import type { AutopilotSettingsDoc } from './autopilot-settings'
import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'

const scope = { teamId: new ObjectId().toHexString(), userId: new ObjectId().toHexString() }
const now = new Date()
const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
const ago = (ms: number) => new Date(now.getTime() - ms)

/** Every task still private, idle and at the message its notice was written for. */
const gate = (extra: Partial<GateDeps> = {}): Partial<GateDeps> => ({
  findConversationsByIds: (_scope, ids) =>
    Promise.resolve(
      ids.map((sessionId): AgentConversation => ({
        ...scope,
        sessionId,
        title: sessionId,
        firstMessage: 'oi',
        messageCount: 2,
        generalAccess: 'none',
        metadata: { source: 'app' },
        createdAt: ago(5 * DAY),
        lastActiveAt: ago(5 * DAY),
      })),
    ),
  externalLinks: () => Promise.resolve(new Set()),
  activeRuns: (rows) => Promise.resolve(rows.map(() => 'idle' as const)),
  hasFullAccess: () => Promise.resolve(false),
  queueState: () => Promise.resolve('idle'),
  readRecentMessages: (_userId, sessionId) =>
    Promise.resolve([
      {
        ...scope,
        sessionId,
        messageId: `human-${sessionId}`,
        role: 'user',
        parts: [{ type: 'text', text: 'Pode seguir?' }],
        metadata: {
          version: 1,
          source: 'nuphos',
          sender: { type: 'user', id: scope.userId, displayName: 'Owner' },
          sentAt: ago(5 * DAY).toISOString(),
        },
        createdAt: ago(5 * DAY),
      } as unknown as AgentMessage,
      {
        ...scope,
        sessionId,
        messageId: `bot-${sessionId}`,
        role: 'assistant',
        parts: [{ type: 'text', text: 'Falta confirmar.' }],
        createdAt: ago(5 * DAY),
      } as unknown as AgentMessage,
    ]),
  ...extra,
})

async function addNotices(count: number, age = 4 * DAY, extra: Record<string, unknown> = {}) {
  const rows = Array.from({ length: count }, (_, i) => {
    const sessionId = `${String(age)}-${String(i)}-${new ObjectId().toHexString()}`

    return {
      _id: sessionId,
      ...scope,
      sessionId,
      lastHumanMessageId: `human-${sessionId}`,
      taskTitle: `Tarefa ${String(i)}`,
      status: 'open' as const,
      verdict: 'needs_user' as const,
      reasonCode: 'needs_decision' as const,
      summary: 'Falta decidir.',
      scheduled: true,
      analyzedAt: ago(age + i),
      updatedAt: ago(age),
      purgeAt: new Date(now.getTime() + 10 * DAY),
      ...extra,
    }
  })

  await autopilotProposals().insertMany(rows)

  return rows
}

async function claimed(extra: Partial<AutopilotSettingsDoc> = {}): Promise<ClaimedSchedule> {
  await autopilotSettings().insertOne({
    ...scope,
    scheduleEnabled: true,
    paused: false,
    intervalMinutes: 30,
    dailyScanLimit: 8,
    locale: 'pt-BR',
    scansToday: 0,
    nextScanAt: ago(MINUTE),
    revision: 1,
    updatedAt: now,
    ...extra,
  })

  return claim(now)
}

async function claim(at: Date): Promise<ClaimedSchedule> {
  const due = await claimDueAutopilotSchedule(at)

  if (due?.account.userId !== scope.userId) throw new Error('Expected this account to be due')

  return due
}

const stored = () => autopilotSettings().findOne(scope)

describe.skipIf(!process.env.TEST_MONGODB_URI)('automatic-check guards on MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
    await Promise.all([setupAutopilot(), setupAutopilotAudit(), setupAutopilotSettings()])
  })
  afterAll(closeDb)
  afterEach(async () => {
    await Promise.all(BERGA_TEAM_DATA.map((entry) => entry.eraseTeam?.(scope.teamId)))
  })

  test('pauses at the limit with a visible reason, and only an explicit resume brings it back', async () => {
    await addNotices(5)
    expect(await pauseForUnreadNotices(await claimed(), now, gate())).toBe(true)
    const paused = await readAutopilotSettings(scope, now)

    expect(paused).toMatchObject({
      scheduleEnabled: true,
      paused: true,
      pausedReason: 'unread_notices',
      pausedUnread: 5,
      revision: 2,
    })
    expect(paused.nextScanAt).toBeUndefined()
    expect(await claimDueAutopilotSchedule(new Date(now.getTime() + DAY))).toBeNull()
    expect(await listBergaAttention(scope)).toMatchObject([{ kind: 'autopilot_paused', unread: 5 }])

    await markNoticesRead(scope, [{ id: 'shown', analyzedAt: now.toISOString() }])
    expect((await stored())?.paused).toBe(true)

    const resumed = await updateAutopilotSettings(scope, { revision: 2, paused: false }, now)

    expect(resumed.paused).toBe(false)
    expect(resumed.pausedReason).toBeUndefined()
    expect(resumed.nextScanAt).toBeDefined()
    expect(await listBergaAttention(scope)).toEqual([])
    const next = await claim(new Date(now.getTime() + 31 * MINUTE))

    expect(await pauseForUnreadNotices(next, now, gate())).toBe(false)
    expect(new Set((await listScheduleEvents(scope)).map((entry) => entry.event))).toEqual(
      new Set(['paused_unread', 'resumed']),
    )
    expect(await listAutopilotAudit(scope)).toEqual([])
    expect(await autopilotProposals().countDocuments({ ...scope, status: 'open' })).toBe(5)
  })

  test('counts only scheduled notices, past the window, still open and unread', async () => {
    await addNotices(4)
    await addNotices(3, 2 * DAY)
    await addNotices(3, 4 * DAY, { scheduled: false })
    await addNotices(3, 4 * DAY, { status: 'dismissed' })
    const due = await claimed()

    expect(await pauseForUnreadNotices(due, now, gate())).toBe(false)
    expect((await stored())?.paused).toBe(false)
  })

  test('the member’s own limit and window decide, and 0 never pauses', async () => {
    await addNotices(3, 2 * DAY)
    const due = await claimed({ unreadPauseLimit: 0, unreadPauseDays: 1 })

    expect(await pauseForUnreadNotices(due, now, gate())).toBe(false)
    const saved = await updateAutopilotSettings(scope, { revision: 1, unreadPauseLimit: 3 }, now)

    expect(saved).toMatchObject({ unreadPauseLimit: 3, unreadPauseDays: 1 })
    const next = await claim(new Date(now.getTime() + 31 * MINUTE))

    expect(await pauseForUnreadNotices(next, now, gate())).toBe(true)
  })

  test('an answered task is not ignored, and one that cannot be checked is not counted', async () => {
    const [first, second] = await addNotices(5)
    const due = await claimed()
    const answered = gate({
      activeRuns: (rows) =>
        Promise.resolve(rows.map((row) => (row.sessionId === first?.sessionId ? 'busy' : 'idle'))),
    })

    expect(await pauseForUnreadNotices(due, now, answered)).toBe(false)
    expect(await autopilotProposals().findOne({ _id: first?._id })).toMatchObject({
      status: 'stale',
    })
    await addNotices(1)
    const unreachable = gate({
      activeRuns: (rows) =>
        Promise.resolve(
          rows.map((row) => (row.sessionId === second?.sessionId ? 'unavailable' : 'idle')),
        ),
    })

    expect(await pauseForUnreadNotices(due, now, unreachable)).toBe(false)
    expect(
      await pauseForUnreadNotices(
        due,
        now,
        gate({ activeRuns: () => Promise.reject(new Error('down')) }),
      ),
    ).toBe(false)
    expect((await stored())?.paused).toBe(false)
  })

  test('a read or a settings change during the count wins over the pause', async () => {
    const rows = await addNotices(6)
    const due = await claimed()
    const reading = gate({
      activeRuns: async (sessions) => {
        await markNoticesRead(scope, [
          { id: 'shown', analyzedAt: rows[0]?.analyzedAt.toISOString() ?? '' },
        ])

        return sessions.map(() => 'idle' as const)
      },
    })

    expect(await pauseForUnreadNotices(due, now, reading)).toBe(false)
    expect((await stored())?.paused).toBe(false)
    await autopilotSettings().updateOne(scope, { $unset: { noticesReadThrough: '' } })
    const changing = gate({
      activeRuns: async (sessions) => {
        await updateAutopilotSettings(scope, { revision: 1, unreadPauseLimit: 20 }, now)

        return sessions.map(() => 'idle' as const)
      },
    })

    expect(await pauseForUnreadNotices(due, now, changing)).toBe(false)
    expect((await stored())?.paused).toBe(false)
  })

  test('an older read never moves the mark back', async () => {
    await claimed()
    await markNoticesRead(scope, [{ id: 'shown', analyzedAt: ago(DAY).toISOString() }])
    await markNoticesRead(scope, [{ id: 'shown', analyzedAt: ago(2 * DAY).toISOString() }])
    expect((await stored())?.noticesReadThrough).toEqual(ago(DAY))
  })

  test('a long outage gives one late round however many ticks follow, then the next is on time', async () => {
    const dueAt = ago(10 * 60 * MINUTE)
    let scans = 0
    const at = { value: now }
    const tick = () =>
      scanDueAutopilot({
        now: () => at.value,
        checkMembership: () => Promise.resolve('active'),
        readBriefPrefs: () =>
          Promise.resolve({ ...DEFAULT_PREFERENCES, quietStart: 0, quietEnd: 0 }),
        runDiagnostic: () => {
          scans += 1

          return Promise.resolve({ checked: 1, created: 0, failed: 0 })
        },
      })

    await autopilotSettings().insertOne({
      ...scope,
      scheduleEnabled: true,
      paused: false,
      intervalMinutes: 30,
      dailyScanLimit: 24,
      locale: 'pt-BR',
      scansToday: 0,
      nextScanAt: dueAt,
      revision: 1,
      updatedAt: now,
    })
    await tick()
    await tick()
    await tick()
    expect(scans).toBe(1)
    expect((await readAutopilotSettings(scope, now)).lastScanDueAt).toBe(dueAt.toISOString())
    expect(await listScheduleEvents(scope)).toMatchObject([
      { event: 'late_round', dueAt: dueAt.toISOString() },
    ])
    at.value = new Date(now.getTime() + 31 * MINUTE)
    await tick()
    expect(scans).toBe(2)
    expect((await readAutopilotSettings(scope, at.value)).lastScanDueAt).toBeUndefined()
    expect(await autopilotAudit().countDocuments(scope)).toBe(1)
  })

  test('the first due time survives a crash and an offline computer, not a limit the member chose', async () => {
    const dueAt = ago(MINUTE)
    const first = await claimed({ nextScanAt: dueAt })

    expect(first.account.scanDueAt).toEqual(dueAt)
    const afterCrash = await claim(new Date(now.getTime() + 16 * MINUTE))

    expect(afterCrash.account.scanDueAt).toEqual(dueAt)
    const finish = (due: ClaimedSchedule, skipReason: 'runtime_unavailable' | 'quiet_hours') =>
      finishScheduledClaim({
        scope,
        scanLeaseId: due.scanLeaseId,
        now,
        nextScanAt: now,
        scansDay: '2026-12-22',
        consumedBudget: false,
        scanned: false,
        skipReason,
      })

    await finish(afterCrash, 'runtime_unavailable')
    const offline = await claim(now)

    expect(offline.account.scanDueAt).toEqual(dueAt)
    await finish(offline, 'quiet_hours')
    expect((await stored())?.scanDueAt).toBeUndefined()
  })
})
