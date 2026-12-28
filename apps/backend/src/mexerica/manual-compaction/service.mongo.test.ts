// MEP-1981: whose sessions a chat's /compact reaches, and what renewing one leaves behind.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, expect, test } from 'bun:test'

import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'

import { compactionTargets, renewSession } from './service'

const run = test.skipIf(!process.env.TEST_MONGODB_URI)
const owner = randomUUID()
const teamId = randomUUID()

beforeAll(async () => {
  if (process.env.TEST_MONGODB_URI) await connectDb()
})
afterAll(async () => {
  if (!process.env.TEST_MONGODB_URI) return
  await agentConversations().deleteMany({ teamId })
  await closeDb()
})

async function store(over: object) {
  const sessionId = randomUUID()
  const now = new Date()

  await agentConversations().insertOne({
    sessionId,
    userId: owner,
    teamId,
    title: 'Fixture',
    firstMessage: 'hi',
    messageCount: 4,
    createdAt: now,
    lastActiveAt: now,
    ...over,
  })

  return (await agentConversations().findOne({ sessionId }))!
}

run('a chat reaches the caller’s own live Bots, and no one else’s', async () => {
  const mine = await store({ avatar: 'a' })
  const theirs = await store({ avatar: 'b', userId: randomUUID() })
  const gone = await store({ avatar: 'c', archivedAt: new Date() })
  const ids = [mine, theirs, gone].map(({ sessionId }) => sessionId)
  const group = await store({ kind: 'channel', agentSessionIds: ids })

  expect((await compactionTargets(group, owner)).map(({ sessionId }) => sessionId)).toEqual([
    mine.sessionId,
  ])
  const second = await store({ avatar: 'd' })
  const both = await store({
    kind: 'channel',
    agentSessionIds: [mine.sessionId, second.sessionId, theirs.sessionId],
  })
  const renewed = await compactionTargets(both, owner, [second.sessionId, theirs.sessionId])

  expect(renewed.map(({ sessionId }) => sessionId)).toEqual([second.sessionId])
  const others = await store({ kind: 'channel', agentSessionIds: [theirs.sessionId] })

  await expect(compactionTargets(others, owner)).rejects.toMatchObject({
    code: 'compaction_not_owner',
  })
})

run('renewing drops only the session: the chat and the model stay', async () => {
  const bot = await store({
    agentRuntime: 'cursor',
    claudeCodePreview: {
      openabSessionId: 'inner',
      runtimeUrl: 'ws://127.0.0.1:1/acp',
      runtimeDefaults: { model: 'picked' },
    },
  })

  expect(await renewSession(bot, async () => {})).toBe(true)
  const after = (await agentConversations().findOne({ sessionId: bot.sessionId }))!

  expect(after.claudeCodePreview).toBeUndefined()
  expect(after.initialSessionConfig).toEqual({ model: 'picked' })
  expect(after.messageCount).toBe(4)
  // Another session took its place meanwhile: nothing to drop.
  expect(await renewSession(bot, async () => {})).toBe(false)
})
