import '@/routes/agent'

import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { addChannelAgent } from '@/lib/agent/db/bot-membership'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { getConversationTranscriptForAgent } from '@/lib/agent/db/transcript-read'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useRuntimeCatalog } from '@/lib/test/doubles/runtime-catalog'
import { slackAgentThreads } from '@/lib/slack/agent-bot/collections'
import { agent } from '@/routes/agent/router'

import { pluginMarkedBots } from '../plugins/private-bots'

import { holdPage, markPage, noOtherBotReads } from './page-rooms'

import type { AgentConversation } from '@/lib/agent/db/shared'

const teamId = new ObjectId().toHexString()
const owner = new ObjectId().toHexString()
const other = new ObjectId().toHexString()
const scope = { teamId, userId: owner }
const refusal = { code: 'plugin_private_bot' }

useIdentity({
  authenticateToken: () => Promise.resolve({ user: { id: owner } } as never),
  getTeamMembership: () => Promise.resolve({ role: 'MEMBER' } as never),
})

useRuntimeCatalog({
  requireRuntimeInstance: (_teamId, runtimeId) =>
    Promise.resolve({
      id: runtimeId,
      provider: 'claude-code',
      label: 'Fixture',
      status: 'active',
      kind: 'local',
      createdAt: '',
    }),
})

async function add(extra: Partial<AgentConversation> = {}) {
  const sessionId = randomUUID()

  await agentConversations().insertOne({
    sessionId,
    userId: owner,
    teamId,
    title: '',
    firstMessage: '',
    messageCount: 0,
    generalAccess: 'none',
    createdAt: new Date(),
    lastActiveAt: new Date(),
    ...extra,
  })

  return sessionId
}

const bot = (extra: Partial<AgentConversation> = {}) => add({ avatar: 'base', ...extra })
const chat = (agentSessionIds: string[], extra: Partial<AgentConversation> = {}) =>
  add({ kind: 'channel', agentSessionIds, ...extra })

/** A Bot that read a page in its 1:1 chat, with the answer in both histories. */
async function reader() {
  const id = await bot()
  const room = await chat([id])
  const said = randomUUID()

  await agentMessages().insertMany(
    [id, room].map((sessionId) => ({
      sessionId,
      userId: owner,
      messageId: said,
      index: 0,
      role: 'assistant',
      parts: [{ type: 'text', text: 'fictional page' }],
      createdAt: new Date(),
      updatedAt: new Date(),
    })) as never,
  )
  await markPage(scope, [id, room])

  return { id, room, said }
}

const app = new Hono().route('/agent', agent).onError(errorHandler)
const store = (sessionId: string, ids: string[]) =>
  app.request(`/agent/conversations/${sessionId}/transcript?teamId=${teamId}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', authorization: 'Bearer fixture' },
    body: JSON.stringify({
      title: 'Copy',
      import: true,
      agentRuntime: 'claude-code',
      runtimeId: 'local-runtime-1',
      messages: ids.map((id) => ({
        id,
        role: 'assistant',
        parts: [{ type: 'text', text: 'fictional page' }],
      })),
    }),
  })

describe.skipIf(!process.env.TEST_MONGODB_URI)('Where a page was read', () => {
  beforeAll(async () => {
    if (
      config.mongoUri !== process.env.TEST_MONGODB_URI ||
      !/^nuphos_test(?:_|$)/u.test(config.mongoDb)
    )
      throw new Error('Use an isolated nuphos_test database')
    await connectDb()
  })

  afterAll(async () => {
    await Promise.all([
      agentConversations().deleteMany({ teamId }),
      agentMessages().deleteMany({ userId: owner }),
      pluginMarkedBots().deleteMany({ teamId }),
      slackAgentThreads().deleteMany({ teamId: teamId as never }),
    ])
    await closeDb()
  })

  test('the owner copies the history, and each copy keeps the rule', async () => {
    const { id, room, said } = await reader()

    for (const from of [id, room]) {
      const copy = randomUUID()

      expect(await noOtherBotReads(from)).toBe(true)
      const answer = await store(copy, [randomUUID(), said])

      expect([answer.status, await answer.text()]).toEqual([200, expect.any(String)])
      expect(await agentConversations().findOne({ sessionId: copy })).toMatchObject({
        userId: owner,
        generalAccess: 'none',
      })
      expect([...(await holdPage([copy]))]).toEqual([copy])
    }
  })

  test('a copy does not enter a conversation other people read', async () => {
    const { said } = await reader()

    for (const extra of [
      { generalAccess: 'view' as const },
      { participantIds: [other] },
      { webhookId: 'hook' },
    ]) {
      const shared = await add(extra)
      const response = await store(shared, [said])

      expect(response.status).toBe(409)
      expect(await response.text()).toContain('plugin_private_bot')
      expect(await agentMessages().countDocuments({ sessionId: shared })).toBe(0)
      expect((await holdPage([shared])).size).toBe(0)
    }
  })

  test('history that did not come from a page is stored as before', async () => {
    await reader()
    const plain = randomUUID()
    const shared = await add({ generalAccess: 'view' })

    expect((await store(plain, [randomUUID()])).status).toBe(200)
    expect((await store(shared, [randomUUID()])).status).toBe(200)
    expect((await holdPage([plain, shared])).size).toBe(0)
  })

  test("the owner's other Bot enters only when it is theirs alone, and is held to the rule", async () => {
    const { id, room } = await reader()
    const second = await bot()

    await chat([second])
    expect(await addChannelAgent(room, second, owner)).toMatchObject({
      agentSessionIds: [id, second],
    })
    expect(await holdPage([room, second])).toEqual(new Set([room, second]))
    expect(await noOtherBotReads(id)).toBe(true)
    const third = await bot()
    const elsewhere = await chat([third])

    // The rule goes along when the second Bot is the one that enters.
    await addChannelAgent(elsewhere, second, owner)
    expect((await holdPage([elsewhere, third])).size).toBe(2)
  })

  test('a Bot anyone else reads, or that shares a chat with another Bot, does not enter', async () => {
    const { room } = await reader()
    const refused = async (id: string) => {
      await expect(addChannelAgent(room, id, owner)).rejects.toMatchObject(refusal)
      expect((await holdPage([id])).size).toBe(0)
    }

    for (const extra of [
      { generalAccess: 'view' as const },
      { participantIds: [other] },
      { public: true },
    ])
      await refused(await bot(extra))
    for (const extra of [
      { participantIds: [other] },
      { generalAccess: 'reply' as const },
      { participantIds: [other], archivedAt: new Date() },
      { userId: other },
    ]) {
      const id = await bot()

      await chat([id], extra)
      await refused(id)
    }
    const paired = await bot()

    await chat([paired, await bot()])
    await refused(paired)
    const linked = await bot()

    await slackAgentThreads().insertOne({
      sessionId: linked,
      teamId,
      origin: 'user_pickup',
    } as never)
    await refused(linked)
    await expect(addChannelAgent(room, await bot({ userId: other }), other)).rejects.toMatchObject(
      refusal,
    )
  })

  test('the chat keeps the rule after the Bot that read the page left it', async () => {
    const { id, room } = await reader()

    await agentConversations().updateOne({ sessionId: room }, { $set: { agentSessionIds: [] } })
    const shared = await bot()

    await chat([shared], { participantIds: [other] })
    await expect(addChannelAgent(room, shared, owner)).rejects.toMatchObject(refusal)
    expect(await addChannelAgent(room, id, owner)).toMatchObject({ agentSessionIds: [id] })
  })

  test('chats with no page take Bots as before', async () => {
    const [first, second] = [await bot(), await bot()]
    const group = await chat([first], { group: true, participantIds: [other] })

    expect(await addChannelAgent(group, second, owner)).toMatchObject({
      agentSessionIds: [first, second],
    })
    expect((await holdPage([group, first, second])).size).toBe(0)
    expect(await noOtherBotReads(first)).toBe(false)
  })

  test('only the owner, and Bots under the same rule, read the history', async () => {
    const { id, room } = await reader()
    const [stranger, held] = [await bot(), await reader()]
    const read = (sessionId: string, requestingSessionId?: string) =>
      getConversationTranscriptForAgent(owner, { teamId, sessionId, requestingSessionId })

    for (const target of [id, room]) {
      expect(await read(target, stranger)).toBeNull()
      expect(await read(target, held.id)).not.toBeNull()
      expect(await read(target)).not.toBeNull()
    }
    expect(await read(id, id)).not.toBeNull()
    expect(await read(stranger, id)).not.toBeNull()
  })
})
