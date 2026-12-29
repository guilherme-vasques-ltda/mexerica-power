import { Queue } from 'bullmq'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { spreadWithinMinute } from '@/lib/cron'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { closeDb, connectDb } from '@/lib/db'

import { resumeReservedFire, scheduledWithReserve } from './reserve'
import { recoverReservedFires } from './reserve-recovery'
import { reserveView } from './reserve-policy'
import { recordReservedFireDrop, reservedFireStands } from './reserve-reading'
import { cronScheduleId } from './trigger-start-schedules'

import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { TriggerFireOptions } from '@/lib/agent/trigger-executor-context'

const url = process.env.TEST_REDIS_URL
const reading = { account: 'a', runtime: 'r', revision: 1, reset: 'ready' as const }
const balance = async () => reading
const accepted = { sessionId: 'session', run: Promise.resolve() }

describe.skipIf(!process.env.TEST_MONGODB_URI || !url)('flexible scheduled reads', () => {
  const id = new ObjectId()
  const slot = new Date('2027-01-02T13:00:00Z')
  const until = new Date('2027-01-02T15:00:00Z')
  const deadline = new Date('2027-01-02T16:00:00Z')
  const trigger = {
    _id: id,
    userId: 'test',
    name: 'Check the list',
    messageTemplate: 'Count open items',
    createdAt: slot,
    updatedAt: slot,
    targetSessionId: 'session',
    triggerType: 'cron',
    cronExpression: '0 0 1 3 *',
    timeZone: 'UTC',
    enabled: true,
    configRevision: 1,
    reserve: { percent: 20, hours: 3 },
  } as const
  const cronJob = (now: number) => ({
    id: 'run',
    name: 'run-trigger',
    repeatJobKey: cronScheduleId(id.toHexString()),
    opts: {
      prevMillis: now,
      repeat: {
        pattern: spreadWithinMinute(id.toHexString(), trigger.cronExpression),
        tz: trigger.timeZone,
      },
    },
  })
  const hold = {
    ...trigger,
    reserveSlot: slot,
    reserveWait: {
      slot,
      until,
      deadline,
      account: 'a',
      runtime: 'r',
      revision: 1,
      fireId: 'run',
      cronJob: true,
    },
  } satisfies AgentTrigger

  const stamp = {
    account: reading.account,
    runtime: reading.runtime,
    revision: reading.revision,
    deadline: deadline.toISOString(),
  }
  let queue: Queue

  beforeAll(async () => {
    await connectDb()
    queue = new Queue('reserve-' + id.toHexString(), { connection: { url } })
    await queue.waitUntilReady()
  })
  beforeEach(async () => {
    await agentTriggers().deleteOne({ _id: id })
    await queue.drain(true)
  })
  afterAll(async () => {
    await agentTriggers().deleteOne({ _id: id })
    await queue.obliterate({ force: true })
    await queue.close()
    await closeDb()
  })

  const load = async () => (await agentTriggers().findOne({ _id: id }))!

  test('duplicate scheduled arrivals create one durable wait and one job', async () => {
    const now = Date.now()
    const reset = new Date(now + 120000)
    const job = cronJob(now)

    await agentTriggers().insertOne(trigger)
    const schedule = () =>
      scheduledWithReserve(trigger, job, queue, async () => ({ ...reading, reset }))

    expect(await Promise.all([schedule(), schedule()])).toEqual([null, null])
    const jobs = await queue.getDelayed()

    expect(jobs).toHaveLength(1)
    expect(jobs[0]?.data).toEqual({
      reserveId: id.toHexString(),
      resumeSlot: (await load()).reserveSlot?.getTime(),
    })
    expect((await load()).reserveWait?.fireId).toBe('run')
    expect((await load()).lastFiredAt).toBeUndefined()
  })

  test('a private cron retains provenance and never looks at the local Agent balance', async () => {
    const privateTrigger = { ...trigger, personalReads: true as const }
    const now = Date.now()
    const job = cronJob(now)
    let reads = 0
    const read = async () => {
      reads++

      return { ...reading, reset: new Date(now + 120_000) }
    }

    await agentTriggers().insertOne(privateTrigger)
    expect(await scheduledWithReserve(privateTrigger, job, queue, read)).toMatchObject({
      runKind: 'scheduled',
      cronJob: true,
      fireId: job.id,
    })
    expect(
      await scheduledWithReserve(trigger, { ...job, repeatJobKey: 'other' }, queue, read),
    ).toEqual(expect.not.objectContaining({ cronJob: true }))
    expect(reads).toBe(0)
    expect((await load()).reserveWait).toBeUndefined()
    expect(await queue.getDelayedCount()).toBe(0)
    expect(reserveView(privateTrigger, true)).toEqual({})
  })

  test('a private mode change during balance lookup cancels the waiting normal fire', async () => {
    await agentTriggers().insertOne(hold)
    let deliveries = 0
    const deliver = async () => {
      deliveries++

      return accepted
    }
    const read = async () => {
      await agentTriggers().updateOne(
        { _id: id },
        { $set: { personalReads: true }, $inc: { configRevision: 1 } },
      )

      return reading
    }

    await resumeReservedFire(hold, slot.getTime(), deliver, read, () => until)
    expect(deliveries).toBe(0)
    expect((await load()).reserveOutcome).toEqual({ status: 'cancelled', slot })
    expect((await load()).lastFiredAt).toBeUndefined()
  })

  test('a skipped delivery is never marked accepted after a mode or revision change', async () => {
    await agentTriggers().insertOne(hold)

    await resumeReservedFire(
      hold,
      slot.getTime(),
      async () => ({
        ...accepted,
        skipped: true,
      }),
      balance,
      () => until,
    )
    expect((await load()).reserveOutcome).toEqual({ status: 'cancelled', slot })
    expect((await load()).lastFiredAt).toBeUndefined()
  })

  test('an older wait without the original provenance cannot wake an Agent', async () => {
    const legacy = { ...hold, reserveWait: { ...hold.reserveWait, cronJob: undefined } }

    await agentTriggers().insertOne(legacy)
    let deliveries = 0

    await resumeReservedFire(
      legacy,
      slot.getTime(),
      async () => {
        deliveries++

        return accepted
      },
      balance,
      () => until,
    )
    expect(deliveries).toBe(0)
    expect((await load()).reserveOutcome).toEqual({ status: 'cancelled', slot })
  })

  test('an elapsed wait with no job is enqueued again, once per recovery interval', async () => {
    await agentTriggers().insertOne(hold)
    await Promise.all([recoverReservedFires(queue, until), recoverReservedFires(queue, until)])

    const jobs = await queue.getWaiting()

    expect(jobs).toHaveLength(1)
    expect(jobs[0]?.data).toEqual({ reserveId: id.toHexString(), resumeSlot: slot.getTime() })
    await jobs[0]!.remove()
    await recoverReservedFires(queue, new Date(until.getTime() + 60_000))
    expect(await queue.getWaitingCount()).toBe(1)
  })

  test('one claim delivers and the wait clears only after acceptance', async () => {
    await agentTriggers().insertOne(hold)
    let deliveries = 0
    const deliver = async (
      _trigger: AgentTrigger,
      _payload: unknown,
      options: TriggerFireOptions,
    ) => {
      deliveries++
      expect(options).toMatchObject({
        fireId: 'run',
        scheduledFor: slot,
        cronJob: true,
        reservedFire: stamp,
      })
      expect((await load()).reserveWait?.fireId).toBe('run')

      return accepted
    }

    await Promise.all([
      resumeReservedFire(hold, slot.getTime(), deliver, balance, () => until),
      resumeReservedFire(hold, slot.getTime(), deliver, balance, () => until),
    ])
    expect(deliveries).toBe(1)
    expect((await load()).reserveWait).toBeUndefined()
    expect((await load()).lastFiredAt).toEqual(until)
  })

  test('balance lookup failures and interrupted dispatch leave the original delivery recoverable', async () => {
    await agentTriggers().insertOne(hold)
    let clock = until
    const now = () => clock
    const fired: (string | undefined)[] = []
    const deliver = async (
      _trigger: AgentTrigger,
      _payload: unknown,
      options: TriggerFireOptions,
    ) => {
      fired.push(options.fireId)
      if (fired.length === 1) throw new Error('delivery unavailable')

      return accepted
    }

    await resumeReservedFire(
      hold,
      slot.getTime(),
      deliver,
      async () => {
        throw new Error('balance unavailable')
      },
      now,
    )
    expect(fired).toEqual([])
    expect((await load()).reserveWait?.fireId).toBe('run')
    expect((await load()).lastFiredAt).toBeUndefined()
    clock = new Date(until.getTime() + 60_000)
    await resumeReservedFire(await load(), slot.getTime(), deliver, balance, now)
    expect((await load()).reserveWait?.fireId).toBe('run')
    expect((await load()).lastFiredAt).toBeUndefined()
    clock = new Date(until.getTime() + 120_000)
    await resumeReservedFire(await load(), slot.getTime(), deliver, balance, now)
    expect(fired).toEqual(['run', 'run'])
    expect((await load()).reserveWait).toBeUndefined()
  })

  test('a resumed turn that runs and fails follows the ordinary failure counter', async () => {
    await agentTriggers().insertOne({ ...hold, consecutiveFailures: 2, failingSince: slot })
    const failed = () =>
      resumeReservedFire(
        hold,
        slot.getTime(),
        async () => ({ sessionId: 'session', run: Promise.reject(new Error('turn failed')) }),
        balance,
        () => until,
      )

    await expect(failed()).rejects.toThrow('turn failed')
    expect(await load()).toMatchObject({ consecutiveFailures: 3, enabled: true })
    expect((await load()).reserveWait).toBeUndefined()
    await failed()
    expect((await load()).consecutiveFailures).toBe(3)
  })

  test('a changed account cancels and an expired wait fails without delivering', async () => {
    await agentTriggers().insertOne(hold)
    let deliveries = 0
    const deliver = async () => {
      deliveries++

      return accepted
    }

    await resumeReservedFire(
      hold,
      slot.getTime(),
      deliver,
      async () => ({
        ...reading,
        account: 'other',
      }),
      () => until,
    )
    expect(reserveView(await load(), true)).toMatchObject({
      reserveOutcome: { status: 'cancelled', slot },
    })
    expect(reserveView(await load(), false)).toEqual({})
    await agentTriggers().updateOne({ _id: id }, { $set: { reserveWait: hold.reserveWait } })
    await resumeReservedFire(hold, slot.getTime(), deliver, balance, () => deadline)
    expect(reserveView(await load(), true)).toMatchObject({
      reserveOutcome: { status: 'failed', slot },
    })
    expect((await load()).lastFiredAt).toBeUndefined()
    expect(deliveries).toBe(0)
  })

  test('a queued reservation rechecks balance, access, revision and time when its turn starts', async () => {
    await agentTriggers().insertOne(trigger)
    const evaluate = (read = balance, clock = () => until) =>
      reservedFireStands(id.toHexString(), trigger.targetSessionId, stamp, read, clock)

    expect(await evaluate()).toBe(true)
    expect(await evaluate(balance, () => deadline)).toBe(false)
    expect(
      await reservedFireStands(
        id.toHexString(),
        trigger.targetSessionId,
        { ...stamp, deadline: 'invalid' },
        balance,
        () => until,
      ),
    ).toBe(false)
    expect(await evaluate(async () => ({ ...reading, account: 'other' }))).toBe(false)
    expect(
      await reservedFireStands(
        id.toHexString(),
        trigger.targetSessionId,
        stamp,
        async () => undefined,
        () => until,
      ),
    ).toBe(false)
    expect(
      await evaluate(async () => {
        await agentTriggers().updateOne({ _id: id }, { $inc: { configRevision: 1 } })

        return reading
      }),
    ).toBe(false)
  })

  test('a queued rejection is shown for its own slot and leaves a newer wait untouched', async () => {
    await agentTriggers().insertOne({ ...trigger, reserveSlot: slot })
    await recordReservedFireDrop(id.toHexString(), slot.toISOString(), '2026-01-01T00:00:00.000Z')
    expect(reserveView(await load(), true)).toMatchObject({
      reserveOutcome: { slot, status: 'failed' },
    })

    const next = new Date(slot.getTime() + 86_400_000)

    await agentTriggers().updateOne(
      { _id: id },
      { $set: { reserveSlot: next }, $unset: { reserveOutcome: true } },
    )
    await recordReservedFireDrop(id.toHexString(), slot.toISOString(), '2026-01-01T00:00:00.000Z')
    expect((await load()).reserveOutcome).toBeUndefined()
  })

  test('a worker interrupted during a claim leaves a recoverable lease', async () => {
    await agentTriggers().insertOne({
      ...hold,
      reserveWait: { ...hold.reserveWait, claim: 'stopped-worker', retryAt: until },
    })
    const seen: (string | undefined)[] = []

    await resumeReservedFire(
      await load(),
      slot.getTime(),
      async (_trigger, _data, options) => {
        seen.push(options.fireId)

        return accepted
      },
      balance,
      () => until,
    )
    expect(seen).toEqual(['run'])
    expect((await load()).reserveWait).toBeUndefined()
  })
})
