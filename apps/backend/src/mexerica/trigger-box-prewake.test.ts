import { afterEach, beforeEach, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'

import {
  BOX_PREWAKE_JOB,
  cancelPrewakes,
  nextFireAt,
  prepareBoxForFire,
  prewakeJobId,
  reschedulePrewake,
  runPrewake,
  schedulePrewake,
  setPrewakeDeps,
} from './trigger-box-prewake'

import type { PrewakeQueue } from './trigger-box-prewake'
import type { AgentTrigger } from '@/lib/agent/trigger-db'

// Fictitious ids only: no real Box, team or person.
const id = new ObjectId('65f0000000000000000000aa')
const triggerId = id.toHexString()
const BOX_RUNTIME = 'local:user-1:box-1:claude'
const LAPTOP_RUNTIME = 'local:user-1:laptop-1:claude'

type Added = {
  name: string
  data: { prewakeOf: string; fireAt: string }
  jobId: string
  delay: number
}

function fakeQueue() {
  const jobs = new Map<string, Added>()
  const queue: PrewakeQueue = {
    add: (name, data, opts) => {
      // BullMQ keeps the first job of an id: a second add of the same id adds nothing.
      if (!jobs.has(opts.jobId))
        jobs.set(opts.jobId, { name, data, jobId: opts.jobId, delay: opts.delay })

      return Promise.resolve()
    },
    getDelayed: () =>
      Promise.resolve(
        [...jobs.values()].map((job) => ({
          id: job.jobId,
          name: job.name,
          data: job.data,
          remove: () => {
            jobs.delete(job.jobId)

            return Promise.resolve()
          },
        })),
      ),
  }

  return { queue, jobs }
}

function only(jobs: Map<string, Added>): Added {
  const [job] = [...jobs.values()]

  if (!job || jobs.size !== 1) throw new Error(`expected one wake, found ${String(jobs.size)}`)

  return job
}

let trigger: AgentTrigger | null
let runtime: string | undefined
let now: number
let wakes: (string | undefined)[]
let wakeAnswer: () => Promise<boolean>

const cron = (cronExpression: string, extra: Partial<AgentTrigger> = {}) =>
  ({
    _id: id,
    userId: 'user-1',
    teamId: 'team-1',
    name: 'Resumo da manhã',
    triggerType: 'cron',
    cronExpression,
    enabled: true,
    targetSessionId: 'session-1',
    ...extra,
  }) as unknown as AgentTrigger

beforeEach(() => {
  trigger = cron('0 8 * * *')
  runtime = BOX_RUNTIME
  now = Date.parse('2026-12-21T07:00:00Z')
  wakes = []
  wakeAnswer = () => Promise.resolve(true)
  setPrewakeDeps({
    boxes: () => true,
    trigger: () => Promise.resolve(trigger),
    placement: () =>
      Promise.resolve(runtime ? { runtimeId: runtime, online: false } : { refused: 'owner_left' }),
    onBox: (runtimeId) => Promise.resolve(runtimeId === BOX_RUNTIME),
    wake: (runtimeId) => {
      wakes.push(runtimeId)

      return wakeAnswer()
    },
    now: () => now,
  })
})

afterEach(() => setPrewakeDeps())

const fireOf = (expression: string, timeZone?: string, after = new Date(now)) =>
  nextFireAt({ triggerId, cronExpression: expression, timeZone }, after)!

test('a daily routine on a Box gets one wake 2 minutes before its fire, with an id of trigger and slot', async () => {
  const { queue, jobs } = fakeQueue()
  const fireAt = fireOf('0 8 * * *')

  expect(fireAt.toISOString().slice(0, 16)).toBe('2026-12-21T08:00')
  const jobId = await schedulePrewake(queue, { triggerId })

  expect(jobId).toBe(prewakeJobId(triggerId, fireAt))
  expect(jobId).not.toContain(':')
  expect([...jobs.values()]).toEqual([
    {
      name: BOX_PREWAKE_JOB,
      data: { prewakeOf: triggerId, fireAt: fireAt.toISOString() },
      jobId: jobId!,
      delay: fireAt.getTime() - 120_000 - now,
    },
  ])
})

test('saving the schedule twice, or two replicas starting, keeps a single wake', async () => {
  const { queue, jobs } = fakeQueue()

  await Promise.all([
    schedulePrewake(queue, { triggerId }),
    schedulePrewake(queue, { triggerId }),
    reschedulePrewake(queue, { triggerId, cronExpression: '0 8 * * *' }, { drop: false }),
  ])
  expect(jobs.size).toBe(1)
})

test('the wake follows the routine time zone, also across a DST change', async () => {
  // São Paulo has no DST: 08:00 there is 11:00 UTC.
  trigger = cron('0 8 * * *', { timeZone: 'America/Sao_Paulo' })
  expect(fireOf('0 8 * * *', 'America/Sao_Paulo').getUTCHours()).toBe(11)
  // New York leaves DST on 2026-11-01: 08:00 is 12:00 UTC before and 13:00 UTC after.
  const before = fireOf('0 8 * * *', 'America/New_York', new Date('2026-10-30T20:00:00Z'))
  const after = fireOf('0 8 * * *', 'America/New_York', new Date('2026-11-01T20:00:00Z'))

  expect(before.getUTCHours()).toBe(12)
  expect(after.getUTCHours()).toBe(13)

  trigger = cron('0 8 * * *', { timeZone: 'America/New_York' })
  now = Date.parse('2026-11-01T05:00:00Z')
  const { queue, jobs } = fakeQueue()

  await schedulePrewake(queue, { triggerId })
  const job = only(jobs)

  expect(new Date(job.data.fireAt).getUTCHours()).toBe(13)
  expect(job.delay).toBe(Date.parse(job.data.fireAt) - 120_000 - now)
})

test('a fire less than 2 minutes away is woken now when the schedule is saved', async () => {
  const fireAt = fireOf('0 8 * * *', undefined, new Date('2026-12-21T07:59:00Z'))

  now = fireAt.getTime() - 30_000
  const { queue, jobs } = fakeQueue()

  await schedulePrewake(queue, { triggerId })
  expect(only(jobs).delay).toBe(0)
})

test('no wake for a routine off a Box, disabled, expired, gated, prechecked or without a conversation', async () => {
  const cases: [string, () => void][] = [
    [
      'a person’s own computer',
      () => {
        runtime = LAPTOP_RUNTIME
      },
    ],
    [
      'no runtime',
      () => {
        runtime = undefined
      },
    ],
    [
      'disabled',
      () => {
        trigger = cron('0 8 * * *', { enabled: false })
      },
    ],
    [
      'webhook',
      () => {
        trigger = cron('0 8 * * *', { triggerType: 'webhook' } as never)
      },
    ],
    [
      'expired',
      () => {
        trigger = cron('0 8 * * *', { expiresAt: new Date(now + 60_000) })
      },
    ],
    [
      'gated',
      () => {
        trigger = cron('0 8 * * *', { scheduledGate: {} as never })
      },
    ],
    [
      'precheck',
      () => {
        trigger = cron('0 8 * * *', { precheck: {} as never })
      },
    ],
    [
      'unbound',
      () => {
        trigger = cron('0 8 * * *', { targetSessionId: undefined })
      },
    ],
    [
      'deleted',
      () => {
        trigger = null
      },
    ],
  ]

  for (const [, arrange] of cases) {
    trigger = cron('0 8 * * *')
    runtime = BOX_RUNTIME
    arrange()
    const { queue, jobs } = fakeQueue()

    expect(await schedulePrewake(queue, { triggerId })).toBeUndefined()
    expect(jobs.size).toBe(0)
  }
})

test('a deployment that cannot start Boxes schedules nothing', async () => {
  setPrewakeDeps({ boxes: () => false, trigger: () => Promise.resolve(trigger), now: () => now })
  const { queue, jobs } = fakeQueue()

  await schedulePrewake(queue, { triggerId })
  expect(jobs.size).toBe(0)
})

test('changing the time moves the wake; disabling or deleting removes it', async () => {
  const { queue, jobs } = fakeQueue()

  await reschedulePrewake(queue, { triggerId, cronExpression: '0 8 * * *' })
  const first = [...jobs.keys()]

  trigger = cron('30 9 * * *')
  await reschedulePrewake(queue, { triggerId, cronExpression: '30 9 * * *' })
  expect(jobs.size).toBe(1)
  expect([...jobs.keys()]).not.toEqual(first)
  expect(new Date(only(jobs).data.fireAt).getUTCHours()).toBe(9)

  // Another Trigger's wake stays.
  await queue.add(
    BOX_PREWAKE_JOB,
    { prewakeOf: 'other', fireAt: '2026-12-21T10:00:00.000Z' },
    { jobId: 'box-prewake-other-1', delay: 1, attempts: 1, removeOnComplete: 1, removeOnFail: 1 },
  )
  await cancelPrewakes(queue, triggerId)
  expect([...jobs.keys()]).toEqual(['box-prewake-other-1'])
})

test('a failing queue never fails saving or deleting the routine', async () => {
  const broken: PrewakeQueue = {
    add: () => Promise.reject(new Error('redis down')),
    getDelayed: () => Promise.reject(new Error('redis down')),
  }

  await reschedulePrewake(broken, { triggerId, cronExpression: '0 8 * * *' })
  await cancelPrewakes(broken, triggerId)
})

test('the job wakes the Box once for its slot, and nothing for a slot that moved or passed', async () => {
  const fireAt = fireOf('0 8 * * *').toISOString()

  now = Date.parse(fireAt) - 120_000
  expect(await runPrewake({ prewakeOf: triggerId, fireAt })).toBe('woken')
  expect(wakes).toEqual([BOX_RUNTIME])

  // Already up: wakeOfflineBox answers false and nothing starts.
  wakeAnswer = () => Promise.resolve(false)
  expect(await runPrewake({ prewakeOf: triggerId, fireAt })).toBe('not-needed')

  // The routine moved to 09:30 since: the 08:00 job is stale.
  trigger = cron('30 9 * * *')
  wakes = []
  expect(await runPrewake({ prewakeOf: triggerId, fireAt })).toBe('stale')
  // A job that runs after its fire (worker down) wakes nothing: the fire did.
  trigger = cron('0 8 * * *')
  now = Date.parse(fireAt) + 60_000
  expect(await runPrewake({ prewakeOf: triggerId, fireAt })).toBe('stale')
  // Disabled or deleted since.
  now = Date.parse(fireAt) - 120_000
  trigger = cron('0 8 * * *', { enabled: false })
  expect(await runPrewake({ prewakeOf: triggerId, fireAt })).toBe('not-due')
  trigger = null
  expect(await runPrewake({ prewakeOf: triggerId, fireAt })).toBe('not-due')
  expect(wakes).toEqual([])
})

test('a job never carries triggerId, so a worker from before it cannot take it for a cron fire', async () => {
  const { queue, jobs } = fakeQueue()

  await schedulePrewake(queue, { triggerId })
  const [job] = [...jobs.values()]

  expect(job?.data).toEqual({ prewakeOf: triggerId, fireAt: expect.any(String) })
  expect('triggerId' in (job?.data ?? {})).toBe(false)
})

test('a Task whose fire would not be authorized gets no wake, early or at the fire', async () => {
  const { queue, jobs } = fakeQueue()
  const fireAt = fireOf('0 8 * * *').toISOString()

  // Archived, moved to another team or its owner left: the authorized runtime is none.
  runtime = undefined
  expect(await schedulePrewake(queue, { triggerId })).toBeUndefined()
  now = Date.parse(fireAt) - 120_000
  expect(await runPrewake({ prewakeOf: triggerId, fireAt })).toBe('refused')
  now = Date.parse(fireAt)
  await prepareBoxForFire(queue, cron('0 8 * * *'))
  expect(wakes).toEqual([])
  expect(jobs.size).toBe(0)
})

test('a vCPU limit or provider refusal is reported, not thrown, and does not loop', async () => {
  const fireAt = fireOf('0 8 * * *').toISOString()

  now = Date.parse(fireAt) - 120_000
  wakeAnswer = () => Promise.reject(new AppError(402, 'box_vcpu_limit', 'Over the limit'))
  expect(await runPrewake({ prewakeOf: triggerId, fireAt })).toBe('refused')
  wakeAnswer = () => Promise.reject(new AppError(503, 'box_unavailable', 'Down'))
  expect(await runPrewake({ prewakeOf: triggerId, fireAt })).toBe('refused')
  wakeAnswer = () => Promise.reject(new Error('unexpected'))
  expect(await runPrewake({ prewakeOf: triggerId, fireAt })).toBe('failed')
  expect(wakes).toHaveLength(3)
})

test('at the fire, the Box is woken if still offline and the next wake is scheduled', async () => {
  const { queue, jobs } = fakeQueue()

  now = Date.parse(fireOf('0 8 * * *').toISOString())
  await prepareBoxForFire(queue, cron('0 8 * * *'))
  expect(wakes).toEqual([BOX_RUNTIME])
  expect(jobs.size).toBe(1)
  expect(only(jobs).data.fireAt.slice(0, 10)).toBe('2026-12-22')
})

test('a fire repeated by a redelivery schedules the same next wake once', async () => {
  const { queue, jobs } = fakeQueue()

  now = Date.parse(fireOf('0 8 * * *').toISOString())
  await prepareBoxForFire(queue, cron('0 8 * * *'))
  await prepareBoxForFire(queue, cron('0 8 * * *'))
  expect(jobs.size).toBe(1)
})

test('an every-minute routine is kept awake by its fires, without a chain of wake jobs', async () => {
  trigger = cron('* * * * *')
  const { queue, jobs } = fakeQueue()

  await prepareBoxForFire(queue, cron('* * * * *'))
  expect(jobs.size).toBe(0)
  expect(wakes).toHaveLength(1)
})

test('at the fire, a routine off a Box or a refusing limit leaves the fire as it was', async () => {
  const { queue, jobs } = fakeQueue()

  runtime = LAPTOP_RUNTIME
  wakeAnswer = () => Promise.resolve(false)
  await prepareBoxForFire(queue, cron('0 8 * * *'))
  expect(jobs.size).toBe(0)
  // A person's computer is never asked to wake.
  expect(wakes).toEqual([])

  runtime = BOX_RUNTIME
  wakeAnswer = () => Promise.reject(new AppError(402, 'box_vcpu_limit', 'Over the limit'))
  await prepareBoxForFire(queue, cron('0 8 * * *'))
  await prepareBoxForFire(queue, cron('0 8 * * *', { scheduledGate: {} as never }))
  expect(wakes).toEqual([BOX_RUNTIME])
})
