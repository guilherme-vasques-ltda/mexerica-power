// MEP-781: the Agenda keeps each missed run of a routine, with its reason, after a later run
// succeeds. Driven through the same writes the scheduler, the sweep and a dropped turn make, and
// read back through the Agenda route and the Trigger list the Desktop reads, against a real
// database.
import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { agentTriggers } from '@/lib/agent/trigger-db'
import { recordFailedFires } from '@/lib/agent/trigger-failed-runs'
import {
  recordFiresDropped,
  recordTriggerRan,
  sweepMissedTriggerRuns,
} from '@/lib/agent/trigger-missed-runs'
import { MAX_RUN_ANOMALIES } from '@/lib/agent/trigger-run-anomalies'
import { listTriggers } from '@/lib/agent/trigger-service/read'
import { closeDb, connectDb } from '@/lib/db'
import { AppError, errorHandler } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'

import { createMexericaHomeRoutes } from './routes'

import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { Delivered } from '@/lib/agent/trigger-missed-runs'
import type { TeamAuthVariables } from '@/middleware/auth'

const TEAM = new ObjectId()
const OWNER = new ObjectId()
const OTHER = new ObjectId()
const teamId = TEAM.toHexString()
const owner = OWNER.toHexString()
const other = OTHER.toHexString()
const CREATED = new Date('2026-12-01T00:00:00Z')
// Daily at 09:00 UTC; the 12th and the 13th are missed, the 14th runs.
const DAY_12 = new Date('2026-12-12T09:00:00Z')
const DAY_13 = new Date('2026-12-13T09:00:00Z')
const DAY_14 = new Date('2026-12-14T09:00:00Z')
const after = (at: Date, minutes: number) => new Date(at.getTime() + minutes * 60_000)

const notify = mock((..._alert: unknown[]) => null)
const sweepDeps = () => ({ triggers: agentTriggers(), notify })

async function routine(over: Partial<AgentTrigger> = {}): Promise<string> {
  const { insertedId } = await agentTriggers().insertOne({
    userId: owner,
    teamId,
    name: 'Resumo diário',
    triggerType: 'cron',
    cronExpression: '0 9 * * *',
    timeZone: 'UTC',
    targetSessionId: 'session-1',
    messageTemplate: 'go',
    enabled: true,
    configRevision: 1,
    // Fired once before the window, so the sweep reads it as a live schedule.
    lastFiredAt: new Date('2026-12-11T09:00:12Z'),
    createdAt: CREATED,
    updatedAt: CREATED,
    ...over,
  })

  return insertedId.toHexString()
}

/** The message a fire of `triggerId` leaves in its conversation. */
function fire(triggerId: string, receivedAt: Date, scheduled: boolean, id: string): Delivered {
  return {
    id,
    source: 'agent.resource',
    receivedAt: receivedAt.toISOString(),
    ...(scheduled ? { scheduledTriggerId: triggerId } : {}),
    metadata: {
      version: 1,
      sender: { type: 'system', id: `trigger:${triggerId}`, displayName: 'Resumo diário' },
      source: 'agent.resource',
      sentAt: receivedAt.toISOString(),
    },
  }
}

type AgendaRun = { automationId: string; at: string; state: string; reason?: string }
type AgendaBody = {
  runs: AgendaRun[]
  automations: { id: string; anomalies?: { id: string; kind: string; at: string }[] }[]
}

async function agenda(userId: string, now: Date): Promise<AgendaBody> {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('teamId', teamId)
    c.set('userId', userId)
    await next()
  })
  app.route('/', createMexericaHomeRoutes({ now: () => now }))
  const res = await app.request(
    '/automation-runs?from=2026-12-10T00:00:00Z&to=2026-12-16T00:00:00Z',
  )

  expect(res.status).toBe(200)

  return (await res.json()) as AgendaBody
}

const runsOf = (body: AgendaBody, id: string) =>
  body.runs
    .filter((run) => run.automationId === id)
    .map((run) => [run.at.slice(0, 16), run.state, run.reason])

describe.skipIf(!process.env.TEST_MONGODB_URI)('the Agenda keeps every missed run', () => {
  beforeAll(async () => {
    await connectDb()
    await teams().insertOne({
      _id: TEAM,
      name: 'Agenda',
      ownerID: OWNER,
      createdAt: CREATED,
      members: [
        { userId: OWNER, role: 'EDITOR', joinedAt: CREATED },
        { userId: OTHER, role: 'EDITOR', joinedAt: CREATED },
      ],
    } as never)
  })

  afterAll(async () => {
    await teams().deleteOne({ _id: TEAM })
    await agentTriggers().deleteMany({ teamId })
    await closeDb()
  })

  test('two missed runs keep their reasons after a scheduled run succeeds', async () => {
    const id = await routine()

    await sweepMissedTriggerRuns(CREATED, after(DAY_12, 20), sweepDeps())
    await sweepMissedTriggerRuns(CREATED, after(DAY_13, 20), sweepDeps())
    // The 14th fires on time and its turn runs.
    await agentTriggers().updateOne(
      { _id: new ObjectId(id) },
      { $set: { lastFiredAt: after(DAY_14, 0.5) } },
    )
    await recordTriggerRan(id)

    const body = await agenda(owner, after(DAY_14, 60))

    expect(runsOf(body, id)).toEqual([
      ['2026-12-10T09:00', 'past', undefined],
      ['2026-12-11T09:00', 'past', undefined],
      ['2026-12-12T09:00', 'missed', 'did-not-run'],
      ['2026-12-13T09:00', 'missed', 'did-not-run'],
      ['2026-12-14T09:00', 'past', undefined],
      ['2026-12-15T09:00', 'upcoming', undefined],
    ])
    // The legacy marker is still cleared by the run, as the Inbox and alerts expect.
    const row = await agentTriggers().findOne({ _id: new ObjectId(id) })

    expect(row?.missedRunAt).toBeUndefined()
    // The Trigger list the Desktop Agenda reads carries the same history.
    const listed = (await listTriggers({ userId: owner, teamId })).find((t) => t.id === id)

    expect(listed?.runAnomalies?.map((a) => [a.id, a.kind, a.reason])).toEqual([
      [`scheduled:${DAY_12.toISOString()}`, 'scheduled', 'did-not-run'],
      [`scheduled:${DAY_13.toISOString()}`, 'scheduled', 'did-not-run'],
    ])
  })

  test('a sweep or dropped fire seen again records one occurrence and alerts once', async () => {
    const id = await routine()

    notify.mockClear()
    await sweepMissedTriggerRuns(CREATED, after(DAY_12, 20), sweepDeps())
    await sweepMissedTriggerRuns(CREATED, after(DAY_12, 25), sweepDeps())
    // A Run now that ran clears the marker; the same due slot must not be claimed again.
    await recordTriggerRan(id)
    await sweepMissedTriggerRuns(CREATED, after(DAY_12, 30), sweepDeps())
    // The 13th fires, its computer is offline and the queue redelivers the same fire twice.
    const dropped = fire(id, after(DAY_13, 0.4), true, 'fire-13')
    const offline = new AppError(503, 'runtime_offline', 'offline')

    await recordFailedFires(offline, [dropped])
    await recordFailedFires(offline, [dropped])

    const row = await agentTriggers().findOne({ _id: new ObjectId(id) })

    expect(notify).toHaveBeenCalledTimes(1)
    expect(row?.runAnomalies?.map((a) => [a.id, a.reason, a.at.toISOString()])).toEqual([
      [`scheduled:${DAY_12.toISOString()}`, 'did-not-run', DAY_12.toISOString()],
      // Pinned to the time it was due, not the second the queue delivered it.
      [`scheduled:${DAY_13.toISOString()}`, 'did-not-run', DAY_13.toISOString()],
    ])
  })

  test('a run cut off after tools says so, and a manual run never takes a scheduled slot', async () => {
    const id = await routine()
    const manualAt = new Date('2026-12-12T15:42:10Z')

    // Run now at 15:42, cut off after a tool ran; then the 13th's scheduled fire, also cut off.
    await recordFiresDropped([fire(id, manualAt, false, 'manual-1')])
    await recordFiresDropped([fire(id, after(DAY_13, 0.3), true, 'fire-13')])
    await recordFiresDropped([fire(id, after(DAY_13, 0.3), true, 'fire-13')])

    const body = await agenda(owner, after(DAY_14, 60))

    expect(
      runsOf(body, id).filter(([, state]) => state !== 'past' && state !== 'upcoming'),
    ).toEqual([['2026-12-13T09:00', 'missed', 'cut-off-after-tools']])
    expect(
      body.automations.find((a) => a.id === id)?.anomalies?.map((a) => [a.kind, a.at]),
    ).toEqual([
      ['manual', manualAt.toISOString()],
      ['scheduled', DAY_13.toISOString()],
    ])
  })

  test('a row from before the history shows its missed run without a reason', async () => {
    const id = await routine({ missedRunAt: DAY_12 })

    expect(runsOf(await agenda(owner, after(DAY_14, 60)), id)).toContainEqual([
      '2026-12-12T09:00',
      'missed',
      undefined,
    ])
  })

  test('the history keeps only the newest entries of each routine', async () => {
    const id = await routine({ cronExpression: '0 * * * *', lastFiredAt: CREATED })
    const start = new Date('2026-12-10T00:00:00Z')

    for (let hour = 0; hour < MAX_RUN_ANOMALIES + 5; hour++)
      await sweepMissedTriggerRuns(CREATED, after(start, hour * 60 + 20), sweepDeps())

    const row = await agentTriggers().findOne({ _id: new ObjectId(id) })
    const times = row?.runAnomalies?.map((a) => a.at.toISOString()) ?? []

    expect(times).toHaveLength(MAX_RUN_ANOMALIES)
    expect(times[0]).toBe(after(start, 5 * 60).toISOString())
    expect(times.at(-1)).toBe(after(start, (MAX_RUN_ANOMALIES + 4) * 60).toISOString())
  })

  test('another member never reads the owner’s history', async () => {
    const id = await routine({ missedRunAt: DAY_12 })

    await sweepMissedTriggerRuns(CREATED, after(DAY_13, 20), sweepDeps())
    const body = await agenda(other, after(DAY_14, 60))

    expect(body.runs.some((run) => run.automationId === id)).toBe(false)
    expect((await listTriggers({ userId: other, teamId })).some((t) => t.id === id)).toBe(false)
  })
})
