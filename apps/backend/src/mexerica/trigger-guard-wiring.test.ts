import { afterEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useTriggerScheduler } from '@/lib/test/doubles/trigger-scheduler'

// The guard as the trigger service, the failed-turn path and the scheduler use it (MEP-713).
const OWNER = new ObjectId().toHexString()
const TEAM = new ObjectId().toHexString()
const triggerId = new ObjectId()
const BOT = { userId: OWNER, teamId: TEAM, sessionId: 'bot-session' }
const HUMAN = { userId: OWNER, teamId: TEAM }

let stored: Record<string, unknown> = {}
const inserted: Record<string, unknown>[] = []
const updates: Record<string, Record<string, unknown>>[] = []
const incs: Record<string, unknown>[] = []

const row = (extra: Record<string, unknown> = {}) => ({
  _id: triggerId,
  userId: OWNER,
  teamId: TEAM,
  name: 'Morning digest',
  messageTemplate: 'Summarize',
  triggerType: 'cron',
  cronExpression: '0 9 * * *',
  timeZone: 'UTC',
  targetSessionId: 'task',
  enabled: true,
  configRevision: 1,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...extra,
})

const team = {
  _id: new ObjectId(TEAM),
  name: 'Team',
  ownerID: new ObjectId(OWNER),
  contactEmails: [],
  createdAt: new Date(),
  members: [{ userId: new ObjectId(OWNER), role: 'ADMINISTRATOR', joinedAt: new Date() }],
}

useIdentity({ getTeamMembership: async () => ({ role: 'ADMINISTRATOR' }) as never })
useAgentDb({
  getConversationBySessionId: async () =>
    ({ sessionId: 'task', userId: OWNER, teamId: TEAM }) as never,
})
useTriggerScheduler({ scheduleCronTrigger: async () => {}, unscheduleCronTrigger: async () => {} })
useDb({
  withTransaction: (body: (session: never) => Promise<void>) => body({} as never),
  db: () =>
    ({
      collection: (name: string) => ({
        findOne: async () =>
          name === 'agent_triggers'
            ? stored
            : name === 'teams'
              ? team
              : name === 'agent_conversations'
                ? { userId: OWNER, teamId: TEAM }
                : null,
        insertOne: async (doc: Record<string, unknown>) => {
          if (name === 'agent_triggers') inserted.push(doc)

          return { insertedId: new ObjectId() }
        },
        countDocuments: async () => 0,
        findOneAndUpdate: async (_filter: unknown, update: Record<string, unknown>) => {
          if (name === 'agent_triggers') incs.push(update)

          return null
        },
        updateOne: async (_filter: unknown, update: Record<string, Record<string, unknown>>) => {
          if (name === 'agent_triggers') updates.push(update)

          return { matchedCount: 1, modifiedCount: 1 }
        },
        updateMany: async () => ({ matchedCount: 0, modifiedCount: 0 }),
        deleteOne: async () => ({ deletedCount: 1 }),
        deleteMany: async () => ({ deletedCount: 0 }),
        find: () => ({ toArray: async () => [] }),
      }),
    }) as never,
})

const { createTrigger } = await import('@/lib/agent/trigger-service/create')
const { updateTrigger } = await import('@/lib/agent/trigger-service/update')
const { deleteTrigger } = await import('@/lib/agent/trigger-service/delete')
const { recordTriggerRan } = await import('@/lib/agent/trigger-missed-runs')
const { recordFailedFires } = await import('@/lib/agent/trigger-failed-runs')
const { countingTriggerFailures } = await import('./trigger-auto-pause')

afterEach(() => {
  inserted.length = 0
  updates.length = 0
  incs.length = 0
})

const codeOf = (promise: Promise<unknown>) =>
  promise.then(
    () => 'ok',
    (error: { status?: number; code?: string }) => `${error.status} ${error.code}`,
  )

describe('the trigger service applies the Bot draft rule', () => {
  test('a Bot asking for an enabled automation gets a draft that is off', async () => {
    const created = await createTrigger(
      {
        name: 'Digest',
        triggerType: 'cron',
        cronExpression: '0 9 * * *',
        targetSessionId: 'task',
        messageTemplate: 'x',
        enabled: true,
      },
      { ...BOT, source: 'user' },
    )

    expect(created.enabled).toBe(false)
    expect(created.source).toBe('agent')
    expect(inserted[0]).toMatchObject({ enabled: false, lifecycle: 'draft', source: 'agent' })
  })

  test('a person creating from the app is unchanged', async () => {
    await createTrigger(
      {
        name: 'Digest',
        triggerType: 'cron',
        cronExpression: '0 9 * * *',
        targetSessionId: 'task',
        messageTemplate: 'x',
      },
      { ...HUMAN, source: 'user' },
    )

    expect(inserted[0]).toMatchObject({ enabled: true })
    expect(inserted[0]?.lifecycle).toBeUndefined()
    expect(inserted[0]?.source).toBeUndefined()
  })

  test('a Bot cannot edit, delete or switch off an automation the owner armed', async () => {
    stored = row()
    expect(await codeOf(updateTrigger(triggerId.toHexString(), BOT, { name: 'Other' }))).toBe(
      '403 trigger_armed_read_only',
    )
    expect(await codeOf(updateTrigger(triggerId.toHexString(), BOT, { enabled: false }))).toBe(
      '403 trigger_armed_read_only',
    )
    expect(await codeOf(deleteTrigger(triggerId.toHexString(), BOT))).toBe(
      '403 trigger_armed_read_only',
    )
    expect(updates).toHaveLength(0)
  })

  test('a Bot can edit its draft but never switch it on', async () => {
    stored = row({ enabled: false, lifecycle: 'draft' })
    expect(await codeOf(updateTrigger(triggerId.toHexString(), BOT, { enabled: true }))).toBe(
      '403 trigger_arm_needs_owner',
    )
    expect(await codeOf(updateTrigger(triggerId.toHexString(), BOT, { name: 'Renamed' }))).toBe(
      'ok',
    )
  })

  test('the owner switching a paused automation back on arms it and clears its failures', async () => {
    stored = row({
      enabled: false,
      lifecycle: 'draft',
      consecutiveFailures: 5,
      autoPausedAt: new Date(),
    })
    await updateTrigger(triggerId.toHexString(), HUMAN, { enabled: true })
    expect(updates[0]?.$set).toMatchObject({ enabled: true, lifecycle: 'armed' })
    expect(updates[0]?.$unset).toMatchObject({
      consecutiveFailures: true,
      autoPausedAt: true,
      autoPauseReason: true,
    })
  })
})

describe('runs feed the failure count', () => {
  test('a run recorded after the streak began starts a new one', async () => {
    stored = row({
      consecutiveFailures: 4,
      failingSince: new Date('2026-12-14T08:00:00Z'),
      lastRunAt: new Date('2026-12-14T09:00:00Z'),
    })
    await countingTriggerFailures(triggerId.toHexString(), async () => {
      throw new Error('boom')
    }).catch(() => undefined)
    expect(incs).toEqual([
      expect.objectContaining({ $set: expect.objectContaining({ consecutiveFailures: 1 }) }),
    ])
  })

  test('a run that ran leaves the origin’s record alone', async () => {
    await recordTriggerRan(triggerId.toHexString())
    expect(updates[0]?.$unset).toEqual({ failedRunCount: '' })
    // MEP-781: the outage marker is settled apart (writeRunSettled); no write touches the origin.
    expect(JSON.stringify(updates)).not.toMatch(/consecutiveFailures|failingSince|autoPause/)
  })

  test('any failed turn of a fire counts, not only lasting causes', async () => {
    await recordFailedFires(new Error('rate limited'), [
      {
        source: 'agent.resource',
        metadata: { sender: { id: `trigger:${triggerId.toHexString()}` } },
        receivedAt: new Date().toISOString(),
      } as never,
    ])
    expect(incs).toEqual([
      expect.objectContaining({ $set: expect.objectContaining({ consecutiveFailures: 1 }) }),
    ])
  })

  test('a failure inside a streak adds to it', async () => {
    stored = row({
      consecutiveFailures: 2,
      failingSince: new Date('2026-12-14T09:30:00Z'),
      lastRunAt: new Date('2026-12-14T09:00:00Z'),
    })
    await countingTriggerFailures(triggerId.toHexString(), async () => {
      throw new Error('boom')
    }).catch(() => undefined)
    expect(incs).toEqual([expect.objectContaining({ $inc: { consecutiveFailures: 1 } })])
  })

  test('a scheduled fire that throws counts and still fails its job', async () => {
    stored = row()
    await expect(
      countingTriggerFailures(triggerId.toHexString(), async () => {
        throw new Error('boom')
      }),
    ).rejects.toThrow('boom')
    expect(incs).toEqual([
      expect.objectContaining({ $set: expect.objectContaining({ consecutiveFailures: 1 }) }),
    ])
    expect(await countingTriggerFailures(triggerId.toHexString(), async () => 'ran')).toBe('ran')
    expect(incs).toHaveLength(1)
  })
})
