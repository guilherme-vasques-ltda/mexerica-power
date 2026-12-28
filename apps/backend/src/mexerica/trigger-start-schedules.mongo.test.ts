// The cron schedules at a start, against a real MongoDB, a real Redis and the BullMQ the server
// uses. Runs when TEST_MONGODB_URI and TEST_REDIS_URL are set.
import { Queue, Worker } from 'bullmq'
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  setSystemTime,
  spyOn,
  test,
} from 'bun:test'
import Redis from 'ioredis'
import { Collection, ObjectId } from 'mongodb'

import { agentTriggers } from '@/lib/agent/trigger-db'
import { closeDb, connectDb } from '@/lib/db'

import { nextFireAt } from './trigger-box-prewake'
import {
  cronScheduleId,
  newestFireOf,
  restoreCronSchedules,
  upsertCronSchedule,
} from './trigger-start-schedules'

import type { AgentTrigger } from '@/lib/agent/trigger-db'

const { TEST_MONGODB_URI, TEST_REDIS_URL } = process.env
const teamId = new ObjectId().toHexString()
const HOUR = 60 * 60_000
const DAY = 24 * HOUR

type Row = { triggerId: string; cronExpression: string; timeZone?: string }

const edit = (triggerId: string, set: Partial<AgentTrigger>) =>
  agentTriggers().updateOne({ _id: new ObjectId(triggerId) }, { $set: set })

describe.skipIf(!TEST_MONGODB_URI || !TEST_REDIS_URL)('the cron schedules at a start', () => {
  const connection = { url: TEST_REDIS_URL, maxRetriesPerRequest: null }
  let queue: Queue
  let redis: Redis

  /** Saves Triggers, as the service leaves them: in MongoDB and scheduled. */
  async function saved(count: number, over: Partial<AgentTrigger> = {}): Promise<Row[]> {
    const rows = Array.from({ length: count }, () => ({
      _id: new ObjectId(),
      teamId,
      triggerType: 'cron' as const,
      enabled: true,
      cronExpression: '30 9 * * *',
      timeZone: 'America/Sao_Paulo',
      ...over,
    }))

    await agentTriggers().insertMany(rows as unknown as AgentTrigger[])
    const triggers = rows.map(({ _id, cronExpression, timeZone }) => ({
      triggerId: _id.toHexString(),
      cronExpression,
      timeZone,
    }))

    for (const trigger of triggers) await upsertCronSchedule(queue, trigger)

    return triggers
  }

  /** A start, and the Triggers whose schedule it wrote. */
  async function start() {
    const upsert = spyOn(queue, 'upsertJobScheduler')

    try {
      await restoreCronSchedules(queue)

      return upsert.mock.calls.map(([id]) => id)
    } finally {
      upsert.mockRestore()
    }
  }
  /** What Redis holds for a Trigger: its schedule and the fire waiting for it. */
  async function held({ triggerId }: Row) {
    const schedule = await queue.getJobScheduler(cronScheduleId(triggerId))
    const fires = (await queue.getDelayed()).filter(
      (job) => job.repeatJobKey === cronScheduleId(triggerId),
    )

    return {
      // A missing one still reads as an object, by BullMQ's rule for older keys.
      schedule: schedule?.next
        ? {
            pattern: schedule.pattern,
            tz: schedule.tz,
            next: schedule.next,
            job: { name: schedule.name, ...schedule.template },
          }
        : undefined,
      fires: fires.map(({ name, data, opts }) => ({
        name,
        data: data as unknown,
        at: opts.prevMillis,
        pattern: opts.repeat?.pattern,
        tz: opts.repeat?.tz,
        attempts: opts.attempts,
        removeOnComplete: opts.removeOnComplete,
        removeOnFail: opts.removeOnFail,
      })),
    }
  }
  /** What Redis must hold: what writing the schedule now gives. */
  async function expectCurrent(trigger: Row) {
    const found = await held(trigger)

    await queue.removeJobScheduler(cronScheduleId(trigger.triggerId))
    await upsertCronSchedule(queue, trigger)
    expect(found).toEqual(await held(trigger))
    expect(found.fires).toHaveLength(1)
    expect(found.fires[0]?.at).toBe(nextFireAt(trigger, new Date())?.getTime())
  }
  /** Runs what is due, as the server's worker does, and the slot of each run. */
  async function runDue(trigger: Row, during?: (runs: number) => void) {
    const slots: (string | undefined)[] = []
    const row = (await agentTriggers().findOne({ _id: new ObjectId(trigger.triggerId) }))!
    const worker = new Worker(
      queue.name,
      (job) => {
        slots.push(newestFireOf(job, row).scheduledFor?.toISOString())
        during?.(slots.length)

        return Promise.resolve()
      },
      { connection },
    )

    try {
      for (let i = 0; i < 200 && !slots.length; i++) await Bun.sleep(25)
      // Long enough for a second fire, were one due.
      await Bun.sleep(500)
    } finally {
      await worker.close()
    }

    return slots
  }
  async function loseFire({ triggerId }: Row, whole: boolean) {
    const { next } = (await queue.getJobScheduler(cronScheduleId(triggerId)))!
    const id = `repeat:${cronScheduleId(triggerId)}:${String(next)}`

    if (whole) await redis.zrem(queue.toKey('delayed'), id)
    expect(await redis.del(queue.toKey(id))).toBe(1)
  }

  beforeAll(async () => {
    await connectDb()
    queue = new Queue(`trigger-start-${teamId}`, { connection })
    redis = new Redis(TEST_REDIS_URL!)
  })
  afterEach(async () => {
    setSystemTime()
    await agentTriggers().deleteMany({ teamId })
    await queue.obliterate({ force: true })
    for (const { key } of await queue.getJobSchedulers()) await queue.removeJobScheduler(key)
  })
  afterAll(async () => {
    await queue.close()
    redis.disconnect()
    await closeDb()
  })

  test('writes nothing and asks MongoDB nothing per Trigger when none changed', async () => {
    const triggers = await saved(30)
    const before = await Promise.all(triggers.map(held))
    const count = spyOn(Collection.prototype, 'countDocuments')

    try {
      const written = await start()

      expect(triggers.filter((one) => written.includes(cronScheduleId(one.triggerId)))).toEqual([])
      expect(count).not.toHaveBeenCalled()
    } finally {
      count.mockRestore()
    }
    expect(await Promise.all(triggers.map(held))).toEqual(before)
    for (const trigger of triggers.slice(0, 3)) await expectCurrent(trigger)
  })

  test('writes the schedules that are not what their Trigger says', async () => {
    const [cron, zone, noZone, unspread, oldJob, lost, lostContent, kept] = (await saved(8)) as [
      Row,
      Row,
      Row,
      Row,
      Row,
      Row,
      Row,
      Row,
    ]
    const changed = [cron, zone, noZone, unspread, oldJob, lost, lostContent]

    // Edited while no server ran, or by one that stopped before it reached Redis.
    cron.cronExpression = '5 4 * * *'
    zone.timeZone = 'Asia/Tokyo'
    delete noZone.timeZone
    await edit(cron.triggerId, { cronExpression: cron.cronExpression })
    await edit(zone.triggerId, { timeZone: zone.timeZone })
    await agentTriggers().updateOne(
      { _id: new ObjectId(noZone.triggerId) },
      { $unset: { timeZone: '' } },
    )
    // Written by earlier versions: at second 0, and with other job options.
    const repeat = { pattern: '30 9 * * *', tz: 'America/Sao_Paulo' }
    const job = (row: Row) => ({ name: 'run-trigger', data: { triggerId: row.triggerId } })

    await queue.upsertJobScheduler(cronScheduleId(unspread.triggerId), repeat, job(unspread))
    const { pattern } = (await queue.getJobScheduler(cronScheduleId(oldJob.triggerId)))!

    await queue.upsertJobScheduler(
      cronScheduleId(oldJob.triggerId),
      { ...repeat, pattern },
      { ...job(oldJob), opts: { attempts: 3, removeOnComplete: 100, removeOnFail: 50 } },
    )
    await loseFire(lost, true)
    await loseFire(lostContent, false)

    const written = await start()

    for (const one of changed) expect(written).toContain(cronScheduleId(one.triggerId))
    expect(written).not.toContain(cronScheduleId(kept.triggerId))
    for (const one of [...changed, kept]) await expectCurrent(one)
  })

  test('writes a next fire the schedule does not give today', async () => {
    // Set by a server whose clock was a year ahead.
    setSystemTime(new Date(Date.now() + 365 * DAY))
    const [trigger] = (await saved(1)) as [Row]

    setSystemTime()
    expect(await start()).toContain(cronScheduleId(trigger.triggerId))
    await expectCurrent(trigger)
  })

  test('schedules a new Trigger, and drops a disabled and a deleted one', async () => {
    const [disabled, deleted, added] = (await saved(3)) as [Row, Row, Row]

    await edit(disabled.triggerId, { enabled: false })
    await agentTriggers().deleteOne({ _id: new ObjectId(deleted.triggerId) })
    await queue.removeJobScheduler(cronScheduleId(added.triggerId))
    await start()
    for (const gone of [disabled, deleted])
      expect(await held(gone)).toEqual({ schedule: undefined, fires: [] })
    await expectCurrent(added)
  })

  test('leaves a fire that came due while the server was down to the worker', async () => {
    // Its last fire was scheduled two days ago, for the day after.
    setSystemTime(new Date(Date.now() - 2 * DAY))
    const triggers = await saved(5)

    setSystemTime()
    const written = await start()
    const ran: string[] = []
    const worker = new Worker(
      queue.name,
      (job) => Promise.resolve(ran.push((job.data as Row).triggerId)),
      { connection },
    )

    try {
      expect(triggers.filter((one) => written.includes(cronScheduleId(one.triggerId)))).toEqual([])
      for (let i = 0; i < 200 && ran.length < triggers.length; i++) await Bun.sleep(25)
      await Bun.sleep(100)
    } finally {
      await worker.close()
    }
    // Each once.
    expect(ran).toHaveLength(triggers.length)
    expect(new Set(ran)).toEqual(new Set(triggers.map((one) => one.triggerId)))
    for (const trigger of triggers) await expectCurrent(trigger)
  })

  describe('after the server was down', () => {
    const daily = { cronExpression: '0 8 * * *', timeZone: 'UTC' }
    const hourly = { cronExpression: '0 * * * *', timeZone: 'UTC' }
    const at = (time: string) => new Date(`2030-05-10T${time}:00.000Z`)

    test('one missed fire runs once, however late', async () => {
      setSystemTime(at('07:30'))
      const [trigger] = (await saved(1, daily)) as [Row]

      setSystemTime(at('15:00'))
      await start()
      expect(await runDue(trigger)).toEqual([at('08:00').toISOString()])
      await expectCurrent(trigger)
    })

    test('several missed fires run once, as the newest', async () => {
      setSystemTime(at('07:30'))
      const [trigger] = (await saved(1, hourly)) as [Row]

      setSystemTime(at('12:30'))
      await start()
      expect(await runDue(trigger)).toEqual([at('12:00').toISOString()])
      await expectCurrent(trigger)
    })

    test('a fire that comes due while the late one waits for the worker replaces it', async () => {
      setSystemTime(at('07:30'))
      const [trigger] = (await saved(1, hourly)) as [Row]

      setSystemTime(at('12:30'))
      await start()
      // Every slot of the worker was busy until after the next fire was due.
      setSystemTime(at('13:05'))
      expect(await runDue(trigger)).toEqual([at('13:00').toISOString()])
      await expectCurrent(trigger)
    })

    test('a fire that comes due once the late one has started is a fire of its own', async () => {
      setSystemTime(at('07:30'))
      const [trigger] = (await saved(1, hourly)) as [Row]

      setSystemTime(at('12:30'))
      await start()
      await runDue(trigger, () => setSystemTime(at('12:59')))
      const next = (await held(trigger)).fires

      expect(next).toHaveLength(1)
      expect(new Date(next[0]!.at!).toISOString().slice(0, 16)).toBe('2030-05-10T13:00')
    })
  })

  test('keeps the schedule another replica writes during the start', async () => {
    const [changed, edited] = (await saved(2)) as [Row, Row]
    const other = new Queue(queue.name, { connection })

    await edit(changed.triggerId, { cronExpression: '1 1 * * *' })
    edited.cronExpression = '2 2 * * *'
    // Between what this start read and its first write.
    const upsert = spyOn(queue, 'upsertJobScheduler').mockImplementationOnce(async (...args) => {
      await edit(edited.triggerId, { cronExpression: edited.cronExpression })
      await upsertCronSchedule(other, edited)

      return other.upsertJobScheduler(...args)
    })

    try {
      await restoreCronSchedules(queue)
      expect(upsert).toHaveBeenCalled()
    } finally {
      upsert.mockRestore()
      await other.close()
    }
    await expectCurrent(edited)
    await expectCurrent({ ...changed, cronExpression: '1 1 * * *' })
  })

  test('two replicas starting at once leave one fire per Trigger', async () => {
    const triggers = await saved(20)
    const other = new Queue(queue.name, { connection })

    for (const one of triggers.slice(0, 10)) {
      one.cronExpression = '7 7 * * *'
      await edit(one.triggerId, { cronExpression: one.cronExpression })
    }
    await Promise.all([restoreCronSchedules(queue), restoreCronSchedules(other)])
    await other.close()
    for (const trigger of triggers) await expectCurrent(trigger)
  })

  test('fails the start when a Trigger cannot be scheduled', async () => {
    const [trigger] = (await saved(1)) as [Row]

    await edit(trigger.triggerId, { cronExpression: 'not a cron' })
    await expect(restoreCronSchedules(queue)).rejects.toThrow()
  })
})
