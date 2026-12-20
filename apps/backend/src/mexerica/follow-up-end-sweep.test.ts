import { beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useDb } from '@/lib/test/doubles/db'

// The origin's hourly expiry sweep with the Mexerica end-date note (MEP-958): only the
// sweep that turned the Trigger off posts, and the note never holds the switch-off back.
let row: Record<string, unknown> = {}
let appended: { sessionId: string; id: string }[] = []
let appendFails = false

const due = (filter: Record<string, unknown>) => {
  const before = (filter.expiresAt as { $lte?: Date } | undefined)?.$lte

  return !before || (row.expiresAt instanceof Date && row.expiresAt <= before)
}
const live = (filter: Record<string, unknown>) =>
  String(filter._id ?? row._id) === String(row._id) &&
  (filter.enabled === undefined || filter.enabled === row.enabled) &&
  due(filter)

useDb({
  withTransaction: (body: (session: never) => Promise<void>) => body({} as never),
  db: () => ({
    collection: (name: string) => ({
      find: (filter: Record<string, unknown>) => ({
        toArray: () =>
          Promise.resolve(name === 'agent_triggers' && live(filter) ? [{ ...row }] : []),
      }),
      findOne: () => Promise.resolve(name === 'users' ? { language: 'en' } : null),
      updateOne: (filter: Record<string, unknown>, update: { $set?: object }) => {
        if (name !== 'agent_triggers' || !live(filter))
          return Promise.resolve({ matchedCount: 0, modifiedCount: 0 })
        row = { ...row, ...update.$set }

        return Promise.resolve({ matchedCount: 1, modifiedCount: 1 })
      },
      insertOne: () => Promise.resolve({ insertedId: new ObjectId() }),
    }),
  }),
})
useAgentDb({
  appendConversationMessages: (data) => {
    if (appendFails) return Promise.reject(new Error('transcript down'))
    for (const message of data.messages)
      appended.push({ sessionId: data.sessionId, id: message.id })

    return Promise.resolve(true)
  },
})

const { expireTriggers } = await import('@/lib/agent/trigger-service/read')

beforeEach(() => {
  appended = []
  appendFails = false
  row = {
    _id: new ObjectId(),
    userId: new ObjectId().toHexString(),
    teamId: 'team-1',
    targetSessionId: 'conv-1',
    name: 'Supplier reply',
    triggerType: 'webhook',
    enabled: true,
    configRevision: 0,
    expiresAt: new Date(Date.now() - 60_000),
    messageTemplate: 'Check {{payload}}',
  }
})

describe('expiry sweep with the end-date note', () => {
  test('turns the Trigger off and notes it once in its conversation', async () => {
    expect(await expireTriggers()).toBe(1)

    expect(row.enabled).toBe(false)
    expect(appended).toHaveLength(1)
    expect(appended[0]).toMatchObject({ sessionId: 'conv-1' })
  })

  test('two sweeps in a row note it once', async () => {
    await expireTriggers()
    await expireTriggers()

    expect(appended).toHaveLength(1)
  })

  test('two sweeps at once note it once: only the one that turned it off posts', async () => {
    await Promise.all([expireTriggers(), expireTriggers()])

    expect(row.enabled).toBe(false)
    expect(appended).toHaveLength(1)
  })

  test('a Trigger whose end date is still ahead stays on and is noted nowhere', async () => {
    row.expiresAt = new Date(Date.now() + 60_000)

    expect(await expireTriggers()).toBe(0)
    expect(row.enabled).toBe(true)
    expect(appended).toEqual([])
  })

  test('a Trigger without an end date stays on and is noted nowhere', async () => {
    delete row.expiresAt

    expect(await expireTriggers()).toBe(0)
    expect(row.enabled).toBe(true)
    expect(appended).toEqual([])
  })

  test('a note that fails never holds the switch-off back', async () => {
    appendFails = true

    expect(await expireTriggers()).toBe(1)
    expect(row.enabled).toBe(false)
  })
})
