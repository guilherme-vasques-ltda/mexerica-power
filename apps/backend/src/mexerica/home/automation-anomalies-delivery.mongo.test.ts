// MEP-781 review fixes, against a real database: a fire keeps the slot its scheduler timed it
// for however late it arrives, a late success of that slot clears only the sweep's suspicion of
// it, one loss is one row, and the marker never stands without its history entry.
import { afterAll, beforeAll, describe, expect, mock, setSystemTime, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { agentTriggers } from '@/lib/agent/trigger-db'
import { recordFailedFires } from '@/lib/agent/trigger-failed-runs'
import { triggerHistory } from '@/lib/agent/trigger-history'
import {
  recordDroppedFire,
  recordFiresDropped,
  recordFiresRan,
  recordTriggerRan,
  sweepMissedTriggerRuns,
} from '@/lib/agent/trigger-missed-runs'
import { MAX_RUN_ANOMALIES, droppedFireOf } from '@/lib/agent/trigger-run-anomalies'
import { updateTrigger } from '@/lib/agent/trigger-service/update'
import { closeDb, connectDb } from '@/lib/db'
import { AppError, errorHandler } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'
import { countingTriggerFailures } from '@/mexerica/trigger-auto-pause'
import { TriggerTimedOut } from '@/mexerica/trigger-timeout'

import { createMexericaHomeRoutes } from './routes'

import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { Delivered, MissedRunSweepDeps, TriggerRunDeps } from '@/lib/agent/trigger-missed-runs'
import type { TeamAuthVariables } from '@/middleware/auth'
import type { Filter } from 'mongodb'

const TEAM = new ObjectId()
const OWNER = new ObjectId()
const teamId = TEAM.toHexString()
const owner = OWNER.toHexString()
const CREATED = new Date('2026-12-01T00:00:00Z')
const T = (hhmmss: string) => new Date(`2026-12-14T${hhmmss}Z`)
const offline = new AppError(503, 'runtime_offline', 'offline')

const notify = mock((..._alert: unknown[]) => null)
const deps = (): TriggerRunDeps & MissedRunSweepDeps => ({ triggers: agentTriggers(), notify })

async function routine(over: Partial<AgentTrigger> = {}): Promise<string> {
  const { insertedId } = await agentTriggers().insertOne({
    userId: owner,
    teamId,
    name: 'Resumo',
    triggerType: 'cron',
    cronExpression: '0 * * * *',
    timeZone: 'UTC',
    targetSessionId: 'session-1',
    messageTemplate: 'go',
    enabled: true,
    configRevision: 1,
    lastFiredAt: T('07:00:05'),
    createdAt: CREATED,
    updatedAt: CREATED,
    ...over,
  })

  return insertedId.toHexString()
}

/** A fire's message: `slot` is what its scheduler timed it for; none on older messages. */
function fire(
  triggerId: string,
  receivedAt: Date,
  id: string,
  { slot, manual }: { slot?: Date; manual?: boolean } = {},
): Delivered {
  return {
    id,
    source: 'agent.resource',
    receivedAt: receivedAt.toISOString(),
    ...(manual ? {} : { scheduledTriggerId: triggerId }),
    ...(slot ? { scheduledFor: slot.toISOString() } : {}),
    metadata: {
      version: 1,
      sender: { type: 'system', id: `trigger:${triggerId}`, displayName: 'Resumo' },
      source: 'agent.resource',
      sentAt: receivedAt.toISOString(),
    },
  }
}

const row = async (id: string) => (await agentTriggers().findOne({ _id: new ObjectId(id) }))!
const entries = async (id: string) =>
  ((await row(id)).runAnomalies ?? []).map((entry) => [
    entry.id,
    entry.at.toISOString(),
    entry.firedAt?.toISOString(),
    entry.reason,
  ])
/** What the Desktop and the Agenda rely on: a legacy marker names an entry, or stands alone. */
const markerPlaced = (trigger: AgentTrigger) =>
  !trigger.missedRunAt ||
  (trigger.runAnomalies ?? []).some(
    (entry) =>
      entry.at.getTime() === trigger.missedRunAt!.getTime() ||
      entry.firedAt?.getTime() === trigger.missedRunAt!.getTime(),
  )

async function missedOnAgenda(id: string, from: Date, to: Date, now: Date) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('teamId', teamId)
    c.set('userId', owner)
    await next()
  })
  app.route('/', createMexericaHomeRoutes({ now: () => now }))
  const res = await app.request(
    `/automation-runs?from=${from.toISOString()}&to=${to.toISOString()}`,
  )
  const body = (await res.json()) as {
    runs: { automationId: string; at: string; state: string; reason?: string }[]
  }

  return body.runs
    .filter((run) => run.automationId === id && run.state === 'missed')
    .map((run) => [run.at.slice(11, 16), run.reason])
}

/** The scheduler's write when a fire reaches the worker, before its turn. */
const arrives = (id: string, at: Date) =>
  agentTriggers().updateOne({ _id: new ObjectId(id) }, { $set: { lastFiredAt: at } })

describe.skipIf(!process.env.TEST_MONGODB_URI)('MEP-781: a fire, its slot and its loss', () => {
  beforeAll(async () => {
    await connectDb()
    await teams().insertOne({
      _id: TEAM,
      name: 'Agenda delivery',
      ownerID: OWNER,
      createdAt: CREATED,
      members: [{ userId: OWNER, role: 'EDITOR', joinedAt: CREATED }],
    } as never)
  })

  afterAll(async () => {
    await teams().deleteOne({ _id: TEAM })
    await agentTriggers().deleteMany({ teamId })
    await triggerHistory().deleteMany({ teamId })
    await closeDb()
  })

  test('a rename keeps the missed slot in the calendar and alerts once with the new name', async () => {
    const id = await routine({ cronExpression: '0 9 * * *' })
    const real = agentTriggers()
    const target = {
      notify,
      triggers: {
        find: ((filter: Filter<AgentTrigger>) =>
          real.find({
            ...filter,
            _id: new ObjectId(id),
          })) as MissedRunSweepDeps['triggers']['find'],
        findOneAndUpdate: real.findOneAndUpdate.bind(real),
      },
    } satisfies MissedRunSweepDeps

    try {
      setSystemTime(T('09:05:00'))
      await updateTrigger(id, owner, { name: 'Resumo da manhã' })
    } finally {
      setSystemTime()
    }
    notify.mockClear()
    expect(await sweepMissedTriggerRuns(CREATED, T('09:14:59'), target)).toBe(0)
    expect(await sweepMissedTriggerRuns(CREATED, T('09:15:00'), target)).toBe(1)
    expect(await sweepMissedTriggerRuns(CREATED, T('09:20:00'), target)).toBe(0)
    expect(notify).toHaveBeenCalledTimes(1)
    expect(notify).toHaveBeenCalledWith(
      [owner],
      expect.objectContaining({
        body: 'Resumo da manhã was due at 2026-12-14 09:00 (UTC) and did not run.',
      }),
    )
    expect(await missedOnAgenda(id, T('08:30:00'), T('09:30:00'), T('09:20:00'))).toEqual([
      ['09:00', 'did-not-run'],
    ])
  })

  test('time limits count once per fire and pause at five without declaring an outage', async () => {
    const id = await routine({ targetSessionId: undefined })

    notify.mockClear()
    for (let count = 1; count <= 5; count++) {
      const due = new Date(T('08:00:00').getTime() + (count - 1) * 60 * 60 * 1_000)
      const message = fire(id, due, `fire-${count}`, { slot: due })
      const error = new TriggerTimedOut()

      await expect(
        countingTriggerFailures(id, async () => {
          await recordFailedFires(error, [message], deps())
          throw error
        }),
      ).rejects.toBe(error)
      expect(await row(id)).toMatchObject({ enabled: count < 5, consecutiveFailures: count })
      expect((await row(id)).missedRunAt).toBeUndefined()
    }
    expect((await row(id)).autoPausedAt).toBeInstanceOf(Date)
    expect((await entries(id)).map((entry) => entry[3])).toEqual(Array(5).fill('timed-out'))
    expect(notify).not.toHaveBeenCalled()
  })

  test('a job delivered after the next slot keeps its own slot, and its redelivery adds nothing', async () => {
    // Every minute. The 19:21 job (jitter to 19:21:07) reaches the worker at 19:22:06.
    const id = await routine({ cronExpression: '* * * * *', lastFiredAt: T('19:22:06') })
    const late = fire(id, T('19:22:06'), 'fire-1921', { slot: T('19:21:00') })

    notify.mockClear()
    await recordFailedFires(offline, [late], deps())
    // The queue hands the same fire over again a minute later: same job, same message.
    await recordFailedFires(offline, [{ ...late, receivedAt: T('19:23:10').toISOString() }], deps())

    expect(await entries(id)).toEqual([
      [
        'scheduled:2026-12-14T19:21:00.000Z',
        T('19:21:00').toISOString(),
        T('19:22:06').toISOString(),
        'did-not-run',
      ],
    ])
    expect(notify).toHaveBeenCalledTimes(1)
    expect(await missedOnAgenda(id, T('19:15:00'), T('19:30:00'), T('19:40:00'))).toEqual([
      ['19:21', 'did-not-run'],
    ])
  })

  test('a fire queued before slots were carried is read only against an unchanged schedule', async () => {
    const unchanged = await routine()
    // Edited after the fire arrived: its cron then no longer says which slot it was for.
    const edited = await routine({ updatedAt: T('10:30:00'), cronExpression: '0,30 * * * *' })

    await recordFailedFires(offline, [fire(unchanged, T('10:00:40'), 'old-1')], deps())
    await recordFailedFires(offline, [fire(edited, T('10:00:40'), 'old-2')], deps())

    expect(await entries(unchanged)).toEqual([
      [
        'scheduled:2026-12-14T10:00:00.000Z',
        T('10:00:00').toISOString(),
        T('10:00:40').toISOString(),
        'did-not-run',
      ],
    ])
    expect(await entries(edited)).toEqual([
      [
        'scheduled:fire:old-2',
        T('10:00:40').toISOString(),
        T('10:00:40').toISOString(),
        'did-not-run',
      ],
    ])
    // Kept, but on no slot of the edited schedule.
    expect(await missedOnAgenda(edited, T('09:45:00'), T('10:45:00'), T('11:00:00'))).toEqual([])
  })

  test('a late success of its own slot clears only the sweep’s suspicion of that slot', async () => {
    const id = await routine()

    // 08:00 never fires; 09:00 is late. A Run now at 09:10 is cut off after tools.
    await sweepMissedTriggerRuns(CREATED, T('08:20:00'), deps())
    await sweepMissedTriggerRuns(CREATED, T('09:20:00'), deps())
    await recordFiresDropped([fire(id, T('09:10:00'), 'manual-1', { manual: true })])
    await arrives(id, T('09:25:00'))
    const nine = fire(id, T('09:25:00'), 'fire-0900', { slot: T('09:00:03') })

    await recordFiresRan([nine])
    // A retried write of the same success changes nothing more.
    await recordFiresRan([nine])

    expect(await entries(id)).toEqual([
      ['scheduled:2026-12-14T08:00:00.000Z', T('08:00:00').toISOString(), undefined, 'did-not-run'],
      [
        'manual:fire:manual-1',
        T('09:10:00').toISOString(),
        T('09:10:00').toISOString(),
        'cut-off-after-tools',
      ],
    ])
    expect((await row(id)).missedRunAt).toBeUndefined()
    expect(await missedOnAgenda(id, T('07:30:00'), T('09:30:00'), T('10:00:00'))).toEqual([
      ['08:00', 'did-not-run'],
    ])
  })

  test('a cut-off outlives its slot’s success, whichever of the two is written first', async () => {
    for (const successFirst of [true, false]) {
      const id = await routine()
      const nine = fire(id, T('09:25:00'), 'fire-0900', { slot: T('09:00:00') })

      await sweepMissedTriggerRuns(CREATED, T('09:20:00'), deps())
      await arrives(id, T('09:25:00'))
      if (successFirst) await recordFiresRan([nine])
      await recordFiresDropped([nine])
      if (!successFirst) await recordFiresRan([nine])

      expect(await entries(id)).toEqual([
        [
          'scheduled:2026-12-14T09:00:00.000Z',
          T('09:00:00').toISOString(),
          T('09:25:00').toISOString(),
          'cut-off-after-tools',
        ],
      ])
    }
  })

  test('a sweep that read the row before the slot fired claims nothing once it has', async () => {
    const id = await routine()
    const stale = await row(id)
    const staleSweep: MissedRunSweepDeps = {
      notify,
      triggers: {
        find: () => ({ toArray: () => Promise.resolve([stale]) }),
        findOneAndUpdate: agentTriggers().findOneAndUpdate.bind(agentTriggers()),
      } as unknown as MissedRunSweepDeps['triggers'],
    }

    notify.mockClear()
    await arrives(id, T('09:25:00'))
    await Promise.all([
      recordFiresRan([fire(id, T('09:25:00'), 'fire-0900', { slot: T('09:00:00') })]),
      sweepMissedTriggerRuns(CREATED, T('09:26:00'), staleSweep),
    ])

    expect(await entries(id)).toEqual([])
    expect(notify).not.toHaveBeenCalled()
  })

  test('one loss stays one row when the sweep’s entry learns its fire was cut off', async () => {
    const id = await routine()

    await sweepMissedTriggerRuns(CREATED, T('09:20:00'), deps())
    await arrives(id, T('09:25:00.123'))
    await recordFiresDropped([fire(id, T('09:25:00.123'), 'fire-0900', { slot: T('09:00:00') })])

    const trigger = await row(id)

    expect(await entries(id)).toEqual([
      [
        'scheduled:2026-12-14T09:00:00.000Z',
        T('09:00:00').toISOString(),
        T('09:25:00.123').toISOString(),
        'cut-off-after-tools',
      ],
    ])
    expect(markerPlaced(trigger)).toBe(true)
    expect(await missedOnAgenda(id, T('08:30:00'), T('10:30:00'), T('11:00:00'))).toEqual([
      ['09:00', 'cut-off-after-tools'],
    ])
  })

  test('an offline drop of a fire the sweep already recorded links its arrival, quietly', async () => {
    const id = await routine()

    await sweepMissedTriggerRuns(CREATED, T('09:20:00'), deps())
    notify.mockClear()
    await recordFailedFires(
      offline,
      [fire(id, T('09:25:00'), 'fire-0900', { slot: T('09:00:00') })],
      deps(),
    )

    expect(await entries(id)).toEqual([
      [
        'scheduled:2026-12-14T09:00:00.000Z',
        T('09:00:00').toISOString(),
        T('09:25:00').toISOString(),
        'did-not-run',
      ],
    ])
    expect(notify).not.toHaveBeenCalled()
    expect(markerPlaced(await row(id))).toBe(true)
  })

  test('the marker is never written without its entry, even when a later write fails', async () => {
    const id = await routine()
    let writes = 0
    const failAfterFirst =
      <A extends unknown[], R>(write: (...args: A) => Promise<R>) =>
      (...args: A) =>
        writes++ === 0 ? write(...args) : Promise.reject(new Error('write failed'))
    const real = agentTriggers()
    const flaky = {
      notify,
      triggers: {
        findOne: real.findOne.bind(real),
        findOneAndUpdate: failAfterFirst(real.findOneAndUpdate.bind(real)),
        updateOne: failAfterFirst(real.updateOne.bind(real)),
      },
    } as unknown as TriggerRunDeps
    const nine = droppedFireOf(id, fire(id, T('09:00:30'), 'fire-0900', { slot: T('09:00:00') }))

    await recordDroppedFire(id, nine, flaky).catch(() => undefined)
    await recordTriggerRan(id)

    expect(await entries(id)).toEqual([
      [
        'scheduled:2026-12-14T09:00:00.000Z',
        T('09:00:00').toISOString(),
        T('09:00:30').toISOString(),
        'did-not-run',
      ],
    ])
  })

  test('a fire handed over again after a success neither alerts again nor adds an entry', async () => {
    const id = await routine()
    const nine = droppedFireOf(id, fire(id, T('09:00:30'), 'fire-0900', { slot: T('09:00:00') }))

    notify.mockClear()
    await recordDroppedFire(id, nine, deps())
    await recordTriggerRan(id)
    await recordDroppedFire(id, { ...nine, firedAt: T('09:40:00') }, deps())

    expect(notify).toHaveBeenCalledTimes(1)
    expect(await entries(id)).toHaveLength(1)
    expect(markerPlaced(await row(id))).toBe(true)
  })

  test('replicas recording at once keep one entry per fire, the newest, in due order', async () => {
    const id = await routine()
    const nine = droppedFireOf(id, fire(id, T('09:00:30'), 'fire-0900', { slot: T('09:00:00') }))

    notify.mockClear()
    await Promise.all(Array.from({ length: 5 }, () => recordDroppedFire(id, nine, deps())))
    expect(notify).toHaveBeenCalledTimes(1)
    expect(await entries(id)).toHaveLength(1)

    const many = await routine()
    const day = new Date('2026-12-10T00:00:00Z').getTime()
    const slots = Array.from(
      { length: MAX_RUN_ANOMALIES + 5 },
      (_, h) => new Date(day + h * 3_600_000),
    )

    await Promise.all(
      slots.map((slot, h) =>
        recordDroppedFire(
          many,
          droppedFireOf(
            many,
            fire(many, new Date(slot.getTime() + 30_000), `f${String(h)}`, { slot }),
          ),
          deps(),
        ),
      ),
    )
    const kept = (await entries(many)).map(([, at]) => at)

    expect(kept).toEqual(slots.slice(5).map((slot) => slot.toISOString()))
    expect(markerPlaced(await row(many))).toBe(true)
  })
})
