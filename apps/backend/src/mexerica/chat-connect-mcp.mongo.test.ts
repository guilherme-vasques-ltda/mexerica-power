import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { teamMcpServers } from '@/lib/mcp/team-servers'
import { teamMcpServersRoutes } from '@/routes/team-mcp-servers'

import { answerChatConnect, defaultChatAnswerDeps } from './chat-connect-answer'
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
        {
          id: 'card',
          category: 'preference',
          question: 'Connect your MCP server?',
          options: ["I'll connect it in the app", 'Not now'],
          mexericaConnect: {},
          status: 'open',
          askedAt: new Date(),
        },
      ],
    } as never)
  })
  afterAll(async () => {
    await agentConversations().deleteMany({ sessionId: { $in: [sessionId, botA, botB] } })
    await teamMcpServers().deleteMany({ teamId })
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
            published.push(args.text)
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

  test('when the answer fails, the selection it wrote is taken back and an earlier one is kept', async () => {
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
      { sessionId: botB, userId, teamId, credentialAccess: { mcpServerIds: [earlier, id] } },
    ] as never)
    for (const botId of [botA, botB])
      await mongoConnectionPolicyStore.save(
        { teamId, botId, connection },
        { mode: 'all', effects: [], confirmAllActions: true } as never,
        0,
        userId,
      )
    const answer = answerChatConnect(
      {
        sessionId,
        requestId: 'card',
        connection,
        botIds: [botA, botB],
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
        publish: async () => {
          throw new Error('the card closed meanwhile')
        },
      },
    )

    await expect(answer).rejects.toThrow('the card closed meanwhile')
    const ids = async (botId: string) =>
      (await agentConversations().findOne({ sessionId: botId }))?.credentialAccess?.mcpServerIds

    // Not left usable by the Bot the failed answer added it to; the Bot that had it keeps it.
    expect(await ids(botA)).toEqual([earlier])
    expect(await ids(botB)).toEqual([earlier, id])
  })
})
