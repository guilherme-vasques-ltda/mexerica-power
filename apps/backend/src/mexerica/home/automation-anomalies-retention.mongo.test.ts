// MEP-781 re-review fixes, against a real database: whether an occurrence is new, already kept
// or too old for a full history is decided with its write, so a success landing in between never
// loses a cut-off, an entry left out leaves no marker or alert, and a marker whose entry is
// pushed out keeps naming one. Equal due times keep one order.
import { afterAll, beforeAll, describe, expect, mock, setDefaultTimeout, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { agentTriggers } from '@/lib/agent/trigger-db'
import {
  recordDroppedFire,
  recordTriggerRan,
  sweepMissedTriggerRuns,
} from '@/lib/agent/trigger-missed-runs'
import { MAX_RUN_ANOMALIES, droppedFireOf } from '@/lib/agent/trigger-run-anomalies'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'

import { createMexericaHomeRoutes } from './routes'

import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { MissedRunSweepDeps, TriggerRunDeps } from '@/lib/agent/trigger-missed-runs'
import type { DroppedFire } from '@/lib/agent/trigger-run-anomalies'
import type { TeamAuthVariables } from '@/middleware/auth'

const TEAM = new ObjectId()
const OWNER = new ObjectId()
const teamId = TEAM.toHexString()
const owner = OWNER.toHexString()
const CREATED = new Date('2026-12-01T00:00:00Z')
const T = (hhmmss: string) => new Date(`2026-12-14T${hhmmss}Z`)
const minute = (m: number) => new Date(T('09:00:00').getTime() + m * 60_000)

const notify = mock((..._alert: unknown[]) => null)
const deps = (): TriggerRunDeps & MissedRunSweepDeps => ({ triggers: agentTriggers(), notify })

async function routine(over: Partial<AgentTrigger> = {}): Promise<string> {
  const { insertedId } = await agentTriggers().insertOne({
    userId: owner,
    teamId,
    name: 'Resumo',
    triggerType: 'cron',
    cronExpression: '* * * * *',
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

/** A scheduled fire for `slot` that reached the worker at `arrived`. */
const scheduled = (id: string, slot: Date, arrived: Date): DroppedFire =>
  droppedFireOf(id, {
    id: `fire-${slot.toISOString()}`,
    receivedAt: arrived.toISOString(),
    scheduledTriggerId: id,
    scheduledFor: slot.toISOString(),
  })
/** A Run now: no slot, kept at the time it arrived under its own message. */
const manual = (id: string, arrived: Date, messageId: string): DroppedFire =>
  droppedFireOf(id, { id: messageId, receivedAt: arrived.toISOString() })

const row = async (id: string) => (await agentTriggers().findOne({ _id: new ObjectId(id) }))!
const entries = async (id: string) =>
  ((await row(id)).runAnomalies ?? []).map((entry) => [
    entry.id,
    entry.at.toISOString(),
    entry.firedAt?.toISOString(),
    entry.reason,
  ])
const ids = async (id: string) => ((await row(id)).runAnomalies ?? []).map((entry) => entry.id)
/** What the Desktop and the Agenda rely on: a marker names an entry, unless it is legacy. */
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

/** Fills a Trigger's history with offline drops of `slots`, then a success ends the outage. */
async function fullHistory(id: string, slots: Date[]) {
  for (const slot of slots)
    await recordDroppedFire(id, scheduled(id, slot, new Date(slot.getTime() + 30_000)), deps())
  await recordTriggerRan(id, deps())
  notify.mockClear()
}

/** Triggers whose first write runs `between` right after it returns, before any second one. */
function interleaved(between: () => Promise<unknown>): TriggerRunDeps {
  const triggers = agentTriggers()
  let ran = false
  const after = async <R>(result: R) => {
    if (!ran) {
      ran = true
      await between()
    }

    return result
  }

  return {
    notify,
    triggers: {
      findOne: triggers.findOne.bind(triggers),
      updateOne: (...args: Parameters<typeof triggers.updateOne>) =>
        triggers.updateOne(...args).then(after),
      findOneAndUpdate: (...args: Parameters<typeof triggers.findOneAndUpdate>) =>
        triggers.findOneAndUpdate(...args).then(after),
    } as unknown as TriggerRunDeps['triggers'],
  }
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('MEP-781: one write decides each loss', () => {
  // A full history takes many real writes; a busy machine must not time it out.
  setDefaultTimeout(30_000)

  beforeAll(async () => {
    await connectDb()
    await teams().insertOne({
      _id: TEAM,
      name: 'Agenda retention',
      ownerID: OWNER,
      createdAt: CREATED,
      members: [{ userId: OWNER, role: 'EDITOR', joinedAt: CREATED }],
    } as never)
  })

  afterAll(async () => {
    await teams().deleteOne({ _id: TEAM })
    await agentTriggers().deleteMany({ teamId })
    await closeDb()
  })

  test('a cut-off outlives a success of its slot written between its checks', async () => {
    const cutOff = ['scheduled:2026-12-14T09:00:00.000Z', minute(0).toISOString()]
    const kept = (id: string) => entries(id).then((list) => list.map((e) => [e[0], e[1], e[3]]))

    // The sweep keeps 09:00 as not run; the cut-off of that fire and a success of the same slot
    // then race: the success lands right after the cut-off's first write returns.
    const raced = await routine({ cronExpression: '0 * * * *' })

    await sweepMissedTriggerRuns(T('00:00:00'), T('09:16:00'), deps())
    await recordDroppedFire(
      raced,
      scheduled(raced, minute(0), T('09:16:30')),
      interleaved(() => recordTriggerRan(raced, deps(), minute(0))),
      'cut-off-after-tools',
    )
    expect(await kept(raced)).toEqual([[...cutOff, 'cut-off-after-tools']])

    // Either order in full, and both at once, keep it too; a redelivery adds nothing.
    for (let round = 0; round < 12; round++) {
      const id = await routine({ cronExpression: '0 * * * *' })
      const cut = () =>
        recordDroppedFire(
          id,
          scheduled(id, minute(0), T('09:16:30')),
          deps(),
          'cut-off-after-tools',
        )
      const ran = () => recordTriggerRan(id, deps(), minute(0))

      await sweepMissedTriggerRuns(T('00:00:00'), T('09:16:00'), deps())
      if (round % 3 === 0) await cut().then(ran)
      else if (round % 3 === 1) await ran().then(cut)
      else await Promise.all([cut(), ran(), cut()])
      await cut()
      expect(await kept(id)).toEqual([[...cutOff, 'cut-off-after-tools']])
      expect(markerPlaced(await row(id))).toBe(true)
    }
  })

  test('a loss too old for a full history leaves no marker, no row and no alert', async () => {
    const id = await routine()

    notify.mockClear()

    await fullHistory(
      id,
      Array.from({ length: MAX_RUN_ANOMALIES }, (_, m) => minute(m + 1)),
    )
    const history = await entries(id)
    const cutOff = scheduled(id, minute(0), T('09:25:01'))

    await recordDroppedFire(id, cutOff, deps(), 'cut-off-after-tools')
    expect(await entries(id)).toEqual(history)
    expect((await row(id)).missedRunAt).toBeUndefined()
    expect(notify).not.toHaveBeenCalled()
    const agenda = await missedOnAgenda(id, T('08:55:00'), T('09:30:00'), T('09:40:00'))

    expect(agenda).toHaveLength(MAX_RUN_ANOMALIES)
    expect(agenda.map(([at]) => at)).not.toContain('09:25')
    expect(agenda.map(([at]) => at)).not.toContain('09:00')

    // Handed over again after a success: still nothing, and never an alert.
    await recordTriggerRan(id, deps())
    await recordDroppedFire(
      id,
      { ...cutOff, firedAt: T('09:31:00') },
      deps(),
      'cut-off-after-tools',
    )
    expect((await row(id)).missedRunAt).toBeUndefined()
    expect(notify).not.toHaveBeenCalled()

    // During an outage the marker stays where it was.
    await recordDroppedFire(id, scheduled(id, minute(21), T('09:21:30')), deps())
    const marker = (await row(id)).missedRunAt

    await recordDroppedFire(id, cutOff, deps(), 'cut-off-after-tools')
    expect((await row(id)).missedRunAt).toEqual(marker!)
    expect(notify).toHaveBeenCalledTimes(1)
  })

  test('a marker whose entry is pushed out moves to one the history still names', async () => {
    const id = await routine()

    notify.mockClear()

    await fullHistory(
      id,
      Array.from({ length: MAX_RUN_ANOMALIES - 1 }, (_, m) => minute(m + 2)),
    )
    // 09:01 cut off and delivered at 09:30: the marker names that entry by its arrival.
    await recordDroppedFire(
      id,
      scheduled(id, minute(1), T('09:30:00')),
      deps(),
      'cut-off-after-tools',
    )
    expect((await row(id)).missedRunAt).toEqual(T('09:30:00'))
    expect(notify).toHaveBeenCalledTimes(1)

    // 09:21 pushes 09:01 out. The outage goes on, so no alert, and no legacy row at 09:30.
    await recordDroppedFire(id, scheduled(id, minute(21), T('09:21:30')), deps())
    const after = await row(id)

    expect(await ids(id)).not.toContain('scheduled:2026-12-14T09:01:00.000Z')
    expect(after.missedRunAt).toEqual(T('09:21:30'))
    expect(markerPlaced(after)).toBe(true)
    expect(notify).toHaveBeenCalledTimes(1)
    const agenda = await missedOnAgenda(id, T('08:55:00'), T('09:35:00'), T('09:40:00'))

    expect(agenda.map(([at]) => at)).not.toContain('09:30')
    expect(agenda.map(([at]) => at)).not.toContain('09:01')
  })

  test('equal due times keep one order, and the alert follows what was kept', async () => {
    const id = await routine()
    const at = T('09:00:00')

    for (let n = 10; n < 10 + MAX_RUN_ANOMALIES; n++)
      await recordDroppedFire(id, manual(id, at, `m${String(n)}`), deps())
    await recordTriggerRan(id, deps())
    notify.mockClear()
    const full = await ids(id)

    // Before every kept entry in the order: left out, quietly.
    await recordDroppedFire(id, manual(id, at, 'm05'), deps())
    expect(await ids(id)).toEqual(full)
    expect((await row(id)).missedRunAt).toBeUndefined()
    expect(notify).not.toHaveBeenCalled()

    // After them: kept, the first in the order goes, and the outage is told once.
    await recordDroppedFire(id, manual(id, at, 'm99'), deps())
    expect(await ids(id)).toEqual([...full.slice(1), 'manual:fire:m99'])
    expect(markerPlaced(await row(id))).toBe(true)
    expect(notify).toHaveBeenCalledTimes(1)
  })

  test('replicas crossing the limit together keep the newest, one alert, a placed marker', async () => {
    const id = await routine()

    await fullHistory(
      id,
      Array.from({ length: MAX_RUN_ANOMALIES - 2 }, (_, m) => minute(m + 10)),
    )
    const older = [minute(1), minute(2), minute(3)]
    const newer = [minute(40), minute(41), minute(42)]

    await Promise.all(
      [...older, ...newer].flatMap((slot) => [
        recordDroppedFire(id, scheduled(id, slot, new Date(slot.getTime() + 30_000)), deps()),
        recordDroppedFire(
          id,
          scheduled(id, slot, new Date(slot.getTime() + 45_000)),
          deps(),
          'cut-off-after-tools',
        ),
      ]),
    )
    const slots = (await row(id)).runAnomalies!.map((entry) => entry.at.getTime())

    expect(slots).toHaveLength(MAX_RUN_ANOMALIES)
    expect(slots).toEqual([...slots].sort((a, b) => a - b))
    expect(slots.slice(-3)).toEqual(newer.map((slot) => slot.getTime()))
    expect(slots[0]).toBeGreaterThanOrEqual(minute(3).getTime())
    expect(notify).toHaveBeenCalledTimes(1)
    expect(markerPlaced(await row(id))).toBe(true)
  })

  test('a marker from before the history stays itself, however full the history gets', async () => {
    const id = await routine({ missedRunAt: T('10:30:00') })

    notify.mockClear()

    await recordDroppedFire(id, scheduled(id, minute(0), T('09:00:30')), deps())
    expect((await row(id)).missedRunAt).toEqual(T('10:30:00'))
    expect(notify).not.toHaveBeenCalled()
    for (let m = 1; m <= MAX_RUN_ANOMALIES; m++)
      await recordDroppedFire(id, scheduled(id, minute(m), minute(m)), deps())
    expect((await row(id)).missedRunAt).toEqual(T('10:30:00'))
    expect(await missedOnAgenda(id, T('10:25:00'), T('10:35:00'), T('10:40:00'))).toEqual([
      ['10:30', undefined],
    ])
  })

  test('a run settles only an outage that began by the time its fire arrived', async () => {
    // A late proof that 09:00 ran, its fire having arrived at 09:16:30, and a 10:00 loss. Each
    // order is played out in turn: no race decides which one the test sees.
    for (const order of ['10:00 lost first', '09:00 proven first'] as const) {
      const id = await routine({ cronExpression: '0 * * * *' })

      await sweepMissedTriggerRuns(T('00:00:00'), T('09:16:00'), deps())
      notify.mockClear()
      const proof = () => recordTriggerRan(id, deps(), T('09:00:00'), T('09:16:30'))
      const loss = () => recordDroppedFire(id, scheduled(id, T('10:00:00'), T('10:25:00')), deps())

      await (order === '10:00 lost first' ? loss().then(proof) : proof().then(loss))
      const after = await row(id)

      expect({ order, ids: await ids(id), marker: after.missedRunAt }).toEqual({
        order,
        ids: ['scheduled:2026-12-14T10:00:00.000Z'],
        marker: T('10:25:00'),
      })
      expect(markerPlaced(after)).toBe(true)
      // Proven first, the 09:00 outage ended and 10:00 opened another: one new alert. Lost
      // first, 10:00 was part of the sweep's outage: none.
      const told = order === '10:00 lost first' ? 0 : 1

      expect({ order, told: notify.mock.calls.length }).toEqual({ order, told })
      // 11:00 in the same outage adds nothing, in either order.
      await recordDroppedFire(id, scheduled(id, T('11:00:00'), T('11:00:30')), deps())
      expect({ order, told: notify.mock.calls.length }).toEqual({ order, told })
    }

    // The marker named only the 09:00 entry the run drops (its fire arrived 09:40), while a 09:30
    // loss after that fire stays: the outage goes on, under 09:30's time, and 10:00 is no news.
    const halfHourly = await routine({ cronExpression: '0,30 * * * *' })

    await recordDroppedFire(halfHourly, scheduled(halfHourly, T('09:30:00'), T('09:30:30')), deps())
    await recordDroppedFire(halfHourly, scheduled(halfHourly, T('09:00:00'), T('09:40:00')), deps())
    expect((await row(halfHourly)).missedRunAt).toEqual(T('09:40:00'))
    notify.mockClear()
    await recordTriggerRan(halfHourly, deps(), T('09:00:00'), T('09:16:30'))
    expect(await ids(halfHourly)).toEqual(['scheduled:2026-12-14T09:30:00.000Z'])
    expect((await row(halfHourly)).missedRunAt).toEqual(T('09:30:30'))
    expect(markerPlaced(await row(halfHourly))).toBe(true)
    await recordDroppedFire(halfHourly, scheduled(halfHourly, T('10:00:00'), T('10:00:30')), deps())
    expect(notify).toHaveBeenCalledTimes(0)

    // A loss left from before the run's fire arrived does not carry the outage on: the run ended it.
    const earlier = await routine({ cronExpression: '0,30 * * * *' })

    await recordDroppedFire(earlier, scheduled(earlier, T('08:30:00'), T('08:30:30')), deps())
    await recordDroppedFire(earlier, scheduled(earlier, T('09:00:00'), T('09:40:00')), deps())
    await recordTriggerRan(earlier, deps(), T('09:00:00'), T('09:16:30'))
    expect(await ids(earlier)).toEqual(['scheduled:2026-12-14T08:30:00.000Z'])
    expect((await row(earlier)).missedRunAt).toBeUndefined()

    // A marker that named only the entry the run drops goes with it, however late it is.
    const linked = await routine()

    await recordDroppedFire(linked, scheduled(linked, T('09:00:00'), T('09:40:00')), deps())
    await recordTriggerRan(linked, deps(), T('09:00:00'), T('09:16:30'))
    expect((await row(linked)).missedRunAt).toBeUndefined()
    expect(await ids(linked)).toEqual([])

    // A legacy marker: ended by a run whose fire came after it, kept by one that came before.
    const legacy = await routine({ missedRunAt: T('10:30:00') })

    await recordTriggerRan(legacy, deps(), undefined, T('10:00:00'))
    expect((await row(legacy)).missedRunAt).toEqual(T('10:30:00'))
    await recordTriggerRan(legacy, deps(), undefined, T('10:45:00'))
    expect((await row(legacy)).missedRunAt).toBeUndefined()
  })
})
