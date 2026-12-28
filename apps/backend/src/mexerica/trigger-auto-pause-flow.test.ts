import { beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { useDb } from '@/lib/test/doubles/db'
import { usePushNotify } from '@/lib/test/doubles/push-notify'

// Five failed fires in a row, end to end through the failed-turn path (MEP-713):
// the counter, the origin's pause for lasting causes, the reset and the notice.
const OWNER = new ObjectId().toHexString()
let row: Record<string, unknown> = {}
const notices: { userIds: string[]; push: { title: string; body: string } }[] = []

const matches = (filter: Record<string, unknown>) =>
  String(filter._id) === String(row._id) &&
  (filter.enabled === undefined || filter.enabled === row.enabled)

function apply(update: Record<string, Record<string, unknown>>) {
  for (const [key, value] of Object.entries(update.$set ?? {})) row[key] = value
  for (const key of Object.keys(update.$unset ?? {})) delete row[key]
  for (const [key, value] of Object.entries(update.$inc ?? {}))
    row[key] = ((row[key] as number | undefined) ?? 0) + (value as number)
}

useDb({
  withTransaction: (body: (session: never) => Promise<void>) => body({} as never),
  db: () =>
    ({
      collection: (name: string) => ({
        findOne: async (filter: Record<string, unknown>) =>
          name === 'users'
            ? { language: 'pt-BR' }
            : name === 'agent_triggers' && matches(filter)
              ? { ...row }
              : null,
        findOneAndUpdate: async (filter: Record<string, unknown>, update: never) => {
          if (name !== 'agent_triggers' || !matches(filter)) return null
          apply(update)

          return { ...row }
        },
        updateOne: async (filter: Record<string, unknown>, update: never) => {
          if (name !== 'agent_triggers' || !matches(filter))
            return { matchedCount: 0, modifiedCount: 0 }
          apply(update)

          return { matchedCount: 1, modifiedCount: 1 }
        },
        insertOne: async () => ({ insertedId: new ObjectId() }),
      }),
    }) as never,
})
usePushNotify({
  notifyNudge: (userIds, push) => {
    notices.push({ userIds, push: push as never })
  },
})

const { recordFailedFires } = await import('@/lib/agent/trigger-failed-runs')
const { recordTriggerRan } = await import('@/lib/agent/trigger-missed-runs')

const ORDINARY = new Error('rate limited by the provider')
const LASTING = new Error('prompt is too long: 240000 tokens > 200000 maximum')

const fire = () =>
  ({
    source: 'agent.resource',
    metadata: { sender: { id: `trigger:${String(row._id)}` } },
    receivedAt: new Date().toISOString(),
  }) as never

const fail = async (times: number, error = ORDINARY) => {
  for (let i = 0; i < times; i++) await recordFailedFires(error, [fire()])
}

function trigger(extra: Record<string, unknown>) {
  row = {
    _id: new ObjectId(),
    userId: OWNER,
    teamId: 'team',
    name: 'Resumo',
    targetSessionId: 'task',
    triggerType: 'cron',
    enabled: true,
    configRevision: 1,
    ...extra,
  }
}

beforeEach(() => {
  notices.length = 0
})

describe.each([
  ['set up by the owner', {}],
  [
    'drafted by a Bot and armed by the owner',
    { lifecycle: 'armed', sourceContext: { sessionId: 'bot' } },
  ],
])('an automation %s', (_label, extra) => {
  test('three ordinary failures do not pause it; the fifth does, once, with a notice in the owner’s language', async () => {
    trigger(extra)
    await fail(3)
    expect(row).toMatchObject({ enabled: true, consecutiveFailures: 3 })
    expect(notices).toEqual([])
    await fail(1)
    expect(row.enabled).toBe(true)
    await fail(1)
    expect(row).toMatchObject({ enabled: false, consecutiveFailures: 5 })
    expect(row.autoPausedAt).toBeInstanceOf(Date)
    expect(String(row.autoPauseReason)).toContain('5')
    expect(notices).toHaveLength(1)
    expect(notices[0]).toMatchObject({
      userIds: [OWNER],
      push: { title: 'Gatilho pausado', sessionId: 'task', teamId: 'team' },
    })
    expect(notices[0]?.push.body).toContain('5')
    await fail(2)
    expect(notices).toHaveLength(1)
  })

  test('a run that ran in between starts the count over', async () => {
    trigger(extra)
    await fail(4)
    await new Promise((resolve) => setTimeout(resolve, 5))
    await recordTriggerRan(String(row._id))
    await new Promise((resolve) => setTimeout(resolve, 5))
    await fail(4)
    expect(row).toMatchObject({ enabled: true, consecutiveFailures: 4 })
    expect(notices).toEqual([])
  })
})

describe('exactly five failures in a row, whatever their cause', () => {
  test('a lasting cause no longer pauses at the third; the fifth pauses once and says why', async () => {
    trigger({})
    await fail(4, LASTING)
    expect(row).toMatchObject({ enabled: true, consecutiveFailures: 4 })
    expect(notices).toEqual([])
    await fail(1, LASTING)
    expect(row).toMatchObject({ enabled: false, consecutiveFailures: 5 })
    expect(row.autoPausedAt).toBeInstanceOf(Date)
    expect(String(row.autoPauseReason)).toContain('too long')
    expect(notices).toHaveLength(1)
    expect(notices[0]?.push.body).toContain('5')
  })

  test('the counters run in an order that keeps one pause and the specific reason', async () => {
    trigger({})
    const plan = new AppError(
      402,
      'box_vcpu_limit',
      'Your team’s free cloud computer has used its hours.',
    )

    await fail(5, plan)
    expect(row.enabled).toBe(false)
    expect(String(row.autoPauseReason)).toContain('free cloud computer')
    expect(String(row.executionAuthorizationError)).toContain('free cloud computer')
    expect(notices).toHaveLength(1)
    expect(notices[0]?.push.body).toContain('free cloud computer')
    await fail(1, plan)
    expect(notices).toHaveLength(1)
  })

  test('lasting and ordinary failures count together toward the same five', async () => {
    trigger({})
    await fail(2, LASTING)
    await fail(2)
    expect(row.enabled).toBe(true)
    await fail(1, LASTING)
    expect(row.enabled).toBe(false)
    expect(notices).toHaveLength(1)
  })

  test('a run in between starts over, for lasting causes too', async () => {
    trigger({})
    await fail(4, LASTING)
    await new Promise((resolve) => setTimeout(resolve, 5))
    await recordTriggerRan(String(row._id))
    await new Promise((resolve) => setTimeout(resolve, 5))
    await fail(4, LASTING)
    expect(row).toMatchObject({ enabled: true, consecutiveFailures: 4 })
    expect(notices).toEqual([])
  })

  test('the owner switching it back on starts over; nothing paused comes back by itself', async () => {
    trigger({})
    await fail(5)
    expect(row.enabled).toBe(false)
    await fail(3)
    expect(row.enabled).toBe(false)
    const { humanArmUpdate } = await import('./trigger-guard')
    const armed = humanArmUpdate({ userId: OWNER }, true)

    Object.assign(row, armed.$set, { enabled: true })
    for (const key of Object.keys(armed.$unset)) delete row[key]
    await fail(4)
    expect(row).toMatchObject({ enabled: true, consecutiveFailures: 4 })
    expect(notices).toHaveLength(1)
  })
})

describe('a scheduled fire whose turn fails counts once', () => {
  test('five distinct fires, each failing inside its turn and in the scheduler, pause only at the fifth', async () => {
    const { countingTriggerFailures } = await import('./trigger-auto-pause')

    trigger({})
    // What the scheduler sees: executeTrigger awaits the turn, the turn records the failed
    // fire (reportUndelivered → recordFailedFires) and the same error then reaches the job.
    const scheduledFire = () =>
      countingTriggerFailures(String(row._id), async () => {
        await recordFailedFires(ORDINARY, [fire()])
        throw ORDINARY
      }).catch(() => undefined)

    for (let i = 0; i < 4; i++) await scheduledFire()
    expect(row).toMatchObject({ enabled: true, consecutiveFailures: 4 })
    await scheduledFire()
    expect(row).toMatchObject({ enabled: false, consecutiveFailures: 5 })
    expect(notices).toHaveLength(1)
  })

  test('a computer that stayed offline is a missed run, in the turn and in the scheduler', async () => {
    const { countingTriggerFailures } = await import('./trigger-auto-pause')
    const offline = new AppError(
      409,
      'runtime_offline',
      'The computer running this agent is offline.',
    )

    trigger({})
    for (let i = 0; i < 6; i++)
      await countingTriggerFailures(String(row._id), async () => {
        await recordFailedFires(offline, [fire()])
        throw offline
      }).catch(() => undefined)
    expect(row.enabled).toBe(true)
    expect(row.consecutiveFailures).toBeUndefined()
  })

  test('a fire that fails before any turn starts still counts in the scheduler', async () => {
    const { countingTriggerFailures } = await import('./trigger-auto-pause')

    trigger({})
    await countingTriggerFailures(String(row._id), async () => {
      throw new Error('no conversation')
    }).catch(() => undefined)
    expect(row.consecutiveFailures).toBe(1)
  })
})
