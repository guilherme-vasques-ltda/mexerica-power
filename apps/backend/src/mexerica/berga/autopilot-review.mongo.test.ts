import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'

import { BERGA_TEAM_DATA } from '../team-data/berga-data'

import { listBergaAttention } from './attention'
import { setupAutopilotAudit } from './autopilot-audit'
import { markNoticesRead } from './autopilot-guards'
import { answerAutopilotReview } from './autopilot-review'
import { listScheduleEvents } from './autopilot-schedule-events'
import { claimDueAutopilotSchedule } from './autopilot-scheduler'
import {
  autopilotSettings,
  finishScheduledClaim,
  setupAutopilotSettings,
  updateAutopilotSettings,
} from './autopilot-settings'
import { autopilotProposals, setupAutopilot } from './autopilot-store'

import type { AutopilotSettingsDoc } from './autopilot-settings'

const scope = { teamId: new ObjectId().toHexString(), userId: new ObjectId().toHexString() }
const DAY = 24 * 60 * 60_000
const start = new Date('2026-12-22T12:00:00.000Z')
const day = (n: number) => new Date(start.getTime() + n * DAY)

const stored = () => autopilotSettings().findOne(scope)

async function schedule(extra: Partial<AutopilotSettingsDoc> = {}) {
  await autopilotSettings().insertOne({
    ...scope,
    scheduleEnabled: true,
    paused: false,
    intervalMinutes: 30,
    dailyScanLimit: 8,
    locale: 'pt-BR',
    scansToday: 0,
    nextScanAt: start,
    revision: 1,
    updatedAt: start,
    ...extra,
  })
}

/** One whole round at that moment, due again right after. */
async function round(at: Date, scanned = true) {
  const due = await claimDueAutopilotSchedule(at)

  if (due?.account.userId !== scope.userId) throw new Error('Expected this account to be due')
  await finishScheduledClaim({
    scope,
    scanLeaseId: due.scanLeaseId,
    now: at,
    nextScanAt: at,
    scansDay: at.toISOString().slice(0, 10),
    nextScansToday: 1,
    consumedBudget: scanned,
    scanned,
    ...(scanned ? {} : { skipReason: 'quiet_hours' as const }),
  })
}

async function addNotice(at: Date, scheduled = true) {
  const id = new ObjectId().toHexString()

  await autopilotProposals().insertOne({
    _id: id,
    ...scope,
    sessionId: id,
    lastHumanMessageId: id,
    taskTitle: 'Tarefa',
    status: 'open',
    verdict: 'needs_user',
    reasonCode: 'needs_decision',
    summary: 'Falta decidir.',
    confidence: 'high',
    scheduled,
    analyzedAt: at,
    updatedAt: at,
    purgeAt: day(90),
  })

  return { id, analyzedAt: at.toISOString() }
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('the monthly question on MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
    await Promise.all([setupAutopilot(), setupAutopilotAudit(), setupAutopilotSettings()])
  })
  afterAll(closeDb)
  afterEach(async () => {
    await Promise.all(BERGA_TEAM_DATA.map((entry) => entry.eraseTeam?.(scope.teamId)))
  })

  test('asks after 30 days on, with the checks that ran and the notices opened', async () => {
    await schedule()
    await round(start)
    await round(day(1))
    await round(day(2), false)
    const first = await addNotice(day(1))
    const second = await addNotice(day(2))
    const manual = await addNotice(day(3), false)

    await markNoticesRead(scope, [first])
    await markNoticesRead(scope, [first])
    await markNoticesRead(scope, [first, second, manual])
    await round(day(29))
    expect(await listBergaAttention(scope)).toEqual([])

    await round(day(30))
    expect(await listBergaAttention(scope)).toEqual([
      {
        key: `autopilot-review:${day(30).toISOString()}`,
        kind: 'autopilot_review',
        title: 'Automatic checks',
        scans: 3,
        opened: 2,
        at: day(30).toISOString(),
      },
    ])
    expect(await stored()).toMatchObject({ paused: false, reviewScans: 1, reviewOpened: 0 })
  })

  test('no answer changes nothing and the next period replaces the question', async () => {
    await schedule()
    for (const at of [0, 30, 45, 59]) await round(day(at))
    expect(await listBergaAttention(scope)).toMatchObject([{ at: day(30).toISOString(), scans: 1 }])
    await round(day(60))
    expect(await listBergaAttention(scope)).toMatchObject([{ at: day(60).toISOString(), scans: 3 }])
    await expect(
      answerAutopilotReview(scope, { askedAt: day(30).toISOString(), decision: 'pause' }),
    ).rejects.toMatchObject({ code: 'berga_autopilot_review_closed' })
    expect(await stored()).toMatchObject({ scheduleEnabled: true, paused: false, revision: 1 })
  })

  test('a long server outage asks once, not once per missed period', async () => {
    await schedule()
    await round(start)
    await round(day(100))
    await round(day(101))
    expect(await listBergaAttention(scope)).toMatchObject([
      { at: day(100).toISOString(), scans: 1 },
    ])
  })

  test('keeping closes the question and the checks go on', async () => {
    await schedule()
    await round(start)
    await round(day(30))
    const answer = { askedAt: day(30).toISOString(), decision: 'keep' as const }

    await answerAutopilotReview(scope, answer, day(31))
    expect(await listBergaAttention(scope)).toEqual([])
    expect(await stored()).toMatchObject({ paused: false, revision: 1 })
    await expect(answerAutopilotReview(scope, answer)).rejects.toMatchObject({ status: 409 })
    await round(day(59))
    expect(await listBergaAttention(scope)).toEqual([])
    expect(await listScheduleEvents(scope, day(31))).toMatchObject([{ event: 'review_kept' }])
  })

  test('pausing stops the checks, deletes nothing, and the stopped time does not count', async () => {
    await schedule()
    await round(start)
    await round(day(30))
    const notice = await addNotice(day(30))

    await answerAutopilotReview(
      scope,
      { askedAt: day(30).toISOString(), decision: 'pause' },
      day(40),
    )
    const paused = await stored()

    expect(paused).toMatchObject({ scheduleEnabled: true, paused: true, revision: 2 })
    expect(paused?.pausedReason).toBeUndefined()
    expect(paused?.nextScanAt).toBeUndefined()
    expect(await listBergaAttention(scope)).toEqual([])
    expect(await claimDueAutopilotSchedule(day(41))).toBeNull()
    expect(await autopilotProposals().countDocuments({ _id: notice.id, status: 'open' })).toBe(1)
    expect(await listScheduleEvents(scope, day(40))).toMatchObject([{ event: 'review_paused' }])

    await updateAutopilotSettings(scope, { revision: 2, paused: false }, day(50))
    await round(day(69))
    expect(await listBergaAttention(scope)).toEqual([])
    await round(day(70))
    expect(await listBergaAttention(scope)).toMatchObject([{ kind: 'autopilot_review' }])
  })

  test('pausing or turning off in the settings closes the question and holds the period once', async () => {
    await schedule()
    await round(start)
    await round(day(30))
    await updateAutopilotSettings(scope, { revision: 1, paused: true }, day(31))
    await updateAutopilotSettings(scope, { revision: 2, scheduleEnabled: false }, day(35))
    const held = await stored()

    expect(held?.reviewHeldAt).toEqual(day(31))
    expect(held?.reviewAsk).toBeUndefined()
    await updateAutopilotSettings(
      scope,
      { revision: 3, scheduleEnabled: true, paused: false },
      day(41),
    )
    const back = await stored()

    expect(back?.reviewSince).toEqual(day(40))
    expect(back?.reviewHeldAt).toBeUndefined()
  })

  test('another member’s question is out of reach', async () => {
    await schedule()
    await round(start)
    await round(day(30))
    await expect(
      answerAutopilotReview(
        { ...scope, userId: new ObjectId().toHexString() },
        { askedAt: day(30).toISOString(), decision: 'pause' },
      ),
    ).rejects.toMatchObject({ status: 409 })
    expect((await stored())?.paused).toBe(false)
  })
})
