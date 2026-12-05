import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { teamMcpServers } from '@/lib/mcp/team-servers'
import { teamMcpServersRoutes } from '@/routes/team-mcp-servers'

import { answerChatConnect, defaultChatAnswerDeps } from './chat-connect-answer'
import type { ChatAnswerDeps } from './chat-connect-answer'
import { mcpServerSelectedForBot } from './chat-connect-mcp-select'
import { managedConnections } from './connection-policy-routes'
import { mongoConnectionPolicyStore } from './connection-policy-store'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const MARKER = 'mcp-header-marker-5c2e91'
const userId = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const sessionId = `mcp-card-${new ObjectId().toHexString()}`
const botA = `mcp-bot-a-${new ObjectId().toHexString()}`
const botB = `mcp-bot-b-${new ObjectId().toHexString()}`

process.env.CUSTOM_MCP_BYOK_ENCRYPTION_KEY ??= 'c'.repeat(64)

const app = new Hono()

app.onError(errorHandler)
app.use('*', async (c, next) => {
  c.set('teamId' as never, teamId)
  c.set('userId' as never, userId)
  c.set('teamRole' as never, 'ADMINISTRATOR')
  await next()
})
app.route('/mcp-servers', teamMcpServersRoutes)

describe.skipIf(!mongoEnabled)('an MCP server added from the connect card, with MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
    await agentConversations().insertOne({
      sessionId,
      userId,
      teamId,
      inputRequests: [
        ...['card', 'card-2', 'card-3'].map((id) => ({
          id,
          category: 'preference',
          question: 'Connect your MCP server?',
          options: ["I'll connect it in the app", 'Not now'],
          mexericaConnect: {},
          status: 'open',
          askedAt: new Date(),
        })),
      ],
    } as never)
  })
  afterAll(async () => {
    await agentConversations().deleteMany({ sessionId: { $in: [sessionId, botA, botB] } })
    await teamMcpServers().deleteMany({ teamId })
    await db()
      .collection('mexerica_chat_connect_conclusions')
      .deleteMany({ _id: { $regex: `^${teamId}:` } } as never)
    await closeDb()
  })

  test('the server is selected for the Bot, and its header value never reaches the bot, the conversation or a log line', async () => {
    const printed: string[] = []
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
      spyOn(console, level).mockImplementation((...args: unknown[]) => {
        printed.push(
          args.map((arg) => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' '),
        )
      }),
    )
    const write = spyOn(process.stdout, 'write').mockImplementation((chunk: unknown) => {
      printed.push(String(chunk))

      return true
    })
    const published: string[] = []

    try {
      const created = await app.request('/mcp-servers', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: 'homelab',
          url: 'https://mcp.example.com/mcp',
          headers: [{ name: 'Authorization', value: `Bearer ${MARKER}` }],
        }),
      })
      const createdRaw = await created.text()

      expect(created.status).toBe(201)
      const id = (JSON.parse(createdRaw) as { mcpServer: { id: string } }).mcpServer.id
      const connection = `mcp:${id}`
      const listed = await managedConnections(userId, teamId, 'ADMINISTRATOR')

      expect(listed.map((row) => row.connection)).toContain(connection)
      await mongoConnectionPolicyStore.save(
        { teamId, botId: sessionId, connection },
        { mode: 'selected', effects: ['read'] },
        0,
        userId,
      )
      const answered = await answerChatConnect(
        {
          sessionId,
          requestId: 'card',
          connection,
          botIds: [sessionId],
          userId,
          teamId,
          role: 'ADMINISTRATOR',
        },
        {
          ...defaultChatAnswerDeps,
          botOf: async (conversation) => conversation.sessionId,
          ownBot: async () => true,
          managedConnections,
          store: mongoConnectionPolicyStore,
          publish: async (args) => {
            published.push(await args.answer())
          },
        },
      )

      expect(answered).toEqual({ connection, bots: [sessionId], forThisBot: true })
      expect(published).toHaveLength(1)
      expect(published[0]).toContain('homelab')
      // The Bot the person enabled now loads it: the runtime reads the selection, not the policy.
      expect(
        (await agentConversations().findOne({ sessionId }))?.credentialAccess?.mcpServerIds,
      ).toEqual([id])
      expect(
        await mcpServerSelectedForBot({ botId: sessionId, serverId: id, userId, teamId }),
      ).toBe(true)
      for (const seen of [
        createdRaw,
        JSON.stringify(listed),
        JSON.stringify(answered),
        published[0]!,
        JSON.stringify(await agentConversations().findOne({ sessionId })),
        JSON.stringify(await teamMcpServers().findOne({ teamId })),
        printed.join('\n'),
      ]) {
        expect(seen).not.toContain(MARKER)
      }
    } finally {
      for (const spy of spies) spy.mockRestore()
      write.mockRestore()
    }
  })

  test('a card that is no longer open writes no selection; one that closes writes it before the bot is told', async () => {
    const created = await app.request('/mcp-servers', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'second', url: 'https://mcp.example.com/second' }),
    })

    expect(created.status).toBe(201)
    const id = ((await created.json()) as { mcpServer: { id: string } }).mcpServer.id
    const connection = `mcp:${id}`
    const earlier = new ObjectId().toHexString()

    await agentConversations().insertMany([
      { sessionId: botA, userId, teamId, credentialAccess: { mcpServerIds: [earlier] } },
      { sessionId: botB, userId, teamId, credentialAccess: { mcpServerIds: [earlier] } },
    ] as never)
    for (const botId of [botA, botB])
      await mongoConnectionPolicyStore.save(
        { teamId, botId, connection },
        { mode: 'all', effects: [], confirmAllActions: true } as never,
        0,
        userId,
      )
    const ids = async (botId: string) =>
      (await agentConversations().findOne({ sessionId: botId }))?.credentialAccess?.mcpServerIds
    const answer = (botId: string, publish: ChatAnswerDeps['publish']) =>
      answerChatConnect(
        {
          sessionId,
          requestId: 'card-2',
          connection,
          botIds: [botId],
          userId,
          teamId,
          role: 'ADMINISTRATOR',
        },
        {
          ...defaultChatAnswerDeps,
          botOf: async (conversation) => conversation.sessionId,
          ownBot: async () => true,
          managedConnections,
          store: mongoConnectionPolicyStore,
          publish,
        },
      )

    await expect(
      answer(botA, async () => {
        throw new Error('This question is no longer open')
      }),
    ).rejects.toThrow('no longer open')
    expect(await ids(botA)).toEqual([earlier])
    let seenWhenTold: string[] | undefined

    await answer(botB, async (args) => {
      await args.answer()
      seenWhenTold = await ids(botB)
    })
    expect(seenWhenTold).toEqual([earlier, id])
  })
  test('a card reopened because its bot could not be woken takes only the answer it closed with', async () => {
    const created = await app.request('/mcp-servers', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'third', url: 'https://mcp.example.com/third' }),
    })
    const id = ((await created.json()) as { mcpServer: { id: string } }).mcpServer.id
    const connection = `mcp:${id}`

    for (const botId of [botA, botB])
      await mongoConnectionPolicyStore.save(
        { teamId, botId, connection },
        { mode: 'all', effects: [], confirmAllActions: true } as never,
        0,
        userId,
      )
    const ids = async (botId: string) =>
      (await agentConversations().findOne({ sessionId: botId }))?.credentialAccess?.mcpServerIds
    const answer = (botIds: string[], publish: ChatAnswerDeps['publish']) =>
      answerChatConnect(
        {
          sessionId,
          requestId: 'card-3',
          connection,
          botIds,
          userId,
          teamId,
          role: 'ADMINISTRATOR',
        },
        {
          ...defaultChatAnswerDeps,
          botOf: async (conversation) => conversation.sessionId,
          ownBot: async () => true,
          managedConnections,
          store: mongoConnectionPolicyStore,
          publish,
        },
      )
    const told: string[] = []

    // Closed, selected, then the bot could not be woken: the card is open again.
    await expect(
      answer([botA], async (args) => {
        await args.answer()
        throw new Error('the bot could not be woken')
      }),
    ).rejects.toThrow('could not be woken')
    expect(await ids(botA)).toContain(id)
    await expect(
      answer([botB], async (args) => {
        told.push('the card was closed')
        told.push(await args.answer())
      }),
    ).rejects.toThrow('already answered otherwise')
    expect(await ids(botB)).not.toContain(id)
    expect(told).toEqual([])
    await answer([botA], async (args) => {
      told.push(await args.answer())
    })
    expect(told).toHaveLength(1)
  })
})
