import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { getConversation } from '@/lib/agent/db'
import { agentConversations } from '@/lib/agent/db/shared'
import { answerDecision } from '@/lib/agent/decision-answer'
import { resolveEntityRefs } from '@/lib/agent/entity-refs'
import { AppError } from '@/lib/errors'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { useConversationTurn } from '@/lib/test/doubles/conversation-turn'
import { useIdentity } from '@/lib/test/doubles/identity'
import { createTeamMcpProxyHandler } from '@/lib/mcp/proxy'
import { assembleConversationMcpServers } from '@/lib/mcp/session-servers'
import { teamMcpServers } from '@/lib/mcp/team-servers'
import { teamMcpServersRoutes } from '@/routes/team-mcp-servers'

import { answerChatConnect, defaultChatAnswerDeps } from './chat-connect-answer'
import type { ChatAnswerDeps } from './chat-connect-answer'
import { mcpServerSelectedForBot } from './chat-connect-mcp-select'
import { deliver } from './chat-connect-publisher'
import { managedConnections } from './connection-policy-routes'
import { decideConnectionAction } from './connection-policy'
import { mongoConnectionPolicyStore } from './connection-policy-store'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const MARKER = 'mcp-header-marker-5c2e91'
const userId = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const sessionId = `mcp-card-${new ObjectId().toHexString()}`
const botA = `mcp-bot-a-${new ObjectId().toHexString()}`
const botB = `mcp-bot-b-${new ObjectId().toHexString()}`

if (mongoEnabled) process.env.CUSTOM_MCP_BYOK_ENCRYPTION_KEY ??= 'c'.repeat(64)

const app = new Hono()

useIdentity({ getTeamMembership: async () => ({ role: 'ADMINISTRATOR' }) })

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
      agentRuntime: 'claude-code',
      credentialAccess: { allCredentials: true, mcpServerIds: [] },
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
            published.push((await args.answer(left('card')))!)
          },
        },
      )

      expect(answered).toEqual({ connection, bots: [sessionId], forThisBot: true })
      expect(
        await resolveEntityRefs([{ kind: 'decision', id: 'card' }], { userId, teamId }),
      ).toMatchObject([{ accessible: true, status: 'answered', title: 'Connect your MCP server?' }])
      expect(published).toHaveLength(1)
      expect(published[0]).toContain('homelab')
      // The Bot the person enabled now loads it: the runtime reads the selection, not the policy.
      expect(
        (await agentConversations().findOne({ sessionId }))?.credentialAccess?.mcpServerIds,
      ).toEqual([id])
      expect(
        await mcpServerSelectedForBot({ botId: sessionId, serverId: id, userId, teamId }),
      ).toBe(true)
      const snapshot = await assembleConversationMcpServers({
        agentRuntime: 'claude-code',
        servers: await teamMcpServers().find({ teamId }).toArray(),
        selectedIds: await ids(sessionId),
        checkEgress: async () => undefined,
        proxy: { baseUrl: 'https://example.com/mcp-servers', authorization: 'fixture' },
      })

      expect(snapshot.servers.map((server) => server.name)).toEqual(['homelab'])
      const proxy = new Hono()
      let calls = 0

      proxy.onError(errorHandler)
      proxy.use('*', async (c, next) => {
        c.set('teamId' as never, teamId)
        c.set('agent' as never, { sessionId, userId })
        await next()
      })
      proxy.post(
        '/mcp-servers/:serverId',
        createTeamMcpProxyHandler({
          fetch: async () => {
            calls++

            return new Response(null, { status: 401 })
          },
        }),
      )
      const initialize = () =>
        proxy.request(`/mcp-servers/${id}`, {
          method: 'POST',
          body: JSON.stringify({ jsonrpc: '2.0', method: 'initialize', id: 1 }),
        })

      expect((await initialize()).status).toBe(401)
      await agentConversations().updateOne(
        { sessionId },
        { $set: { 'credentialAccess.mcpServerIds': [] } },
      )
      expect((await initialize()).status).toBe(403)
      expect(calls).toBe(1)
      for (const seen of [
        JSON.stringify(snapshot),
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

  const addServer = async (name: string) => {
    const created = await app.request('/mcp-servers', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, url: `https://mcp.example.com/${name}` }),
    })

    expect(created.status).toBe(201)
    const id = ((await created.json()) as { mcpServer: { id: string } }).mcpServer.id

    for (const botId of [botA, botB])
      await mongoConnectionPolicyStore.save(
        { teamId, botId, connection: `mcp:${id}` },
        { mode: 'all', effects: [], confirmAllActions: true } as never,
        0,
        userId,
      )

    return id
  }
  const ids = async (botId: string) =>
    (await agentConversations().findOne({ sessionId: botId }))?.credentialAccess?.mcpServerIds ?? []
  // The turns the bot was woken for, while its runtime is reachable.
  const turns: string[] = []
  let offline = true

  useConversationTurn({
    startConversationTurn: async (_data, _target, text) => {
      if (offline) throw new Error('runtime offline')
      turns.push(text)

      return { status: 'started' as const, run: Promise.resolve(undefined) }
    },
  })
  const turn = () => import('@/lib/agent/conversation-turn')
  // The answer a concluded card leaves for its bot.
  const left = (requestId: string) => (text: string) =>
    ({
      id: `left-${requestId}`,
      renderedText: text,
      source: 'agent.resource',
      answers: { id: requestId },
    }) as never
  // As the route publishes: the answer closes the card, then the bot is woken, or that fails.
  const answer = (requestId: string, id: string, botIds: string[], wakeFails = false) =>
    answerChatConnect(
      {
        sessionId,
        requestId,
        connection: `mcp:${id}`,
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
        publish: async (args) => {
          if ((await args.answer(left(requestId))) === null)
            throw new AppError(409, 'decision_already_answered', 'This question is no longer open')
          if (wakeFails) throw new Error('the bot could not be woken')
        },
      },
    )

  test('two answers to one card: the card closes once, and only that answer is selected', async () => {
    const earlier = new ObjectId().toHexString()

    await agentConversations().insertMany([
      { sessionId: botA, userId, teamId, credentialAccess: { mcpServerIds: [earlier] } },
      { sessionId: botB, userId, teamId, credentialAccess: { mcpServerIds: [earlier] } },
    ] as never)
    const id = await addServer('second')
    const results = await Promise.allSettled([
      answer('card-2', id, [botA]),
      answer('card-2', id, [botB]),
    ])

    expect(results.map((result) => result.status).toSorted((a, b) => a.localeCompare(b))).toEqual([
      'fulfilled',
      'rejected',
    ])
    const won = results[0]!.status === 'fulfilled' ? botA : botB
    const lost = won === botA ? botB : botA

    expect(await ids(won)).toEqual([earlier, id])
    expect(await ids(lost)).toEqual([earlier])
  })

  test('a concluded card whose bot could not be woken never opens again, not even for an older app', async () => {
    const id = await addServer('third')

    await expect(answer('card-3', id, [botA], true)).rejects.toThrow('could not be woken')
    expect(await ids(botA)).toContain(id)
    const fresh = (await getConversation(sessionId, userId, teamId))!

    expect(fresh.inputRequests?.some((request) => request.id === 'card-3')).toBe(false)
    await expect(answer('card-3', id, [botB])).rejects.toThrow('no longer open')
    expect(await ids(botB)).not.toContain(id)
    // An older app picking "Not now" is refused as well: the card is concluded.
    await expect(
      answerDecision({
        conversation: fresh,
        requestId: 'card-3',
        answer: { choices: ['Not now'] },
        actor: { id: userId, displayName: 'Owner' },
        teamId,
      }),
    ).rejects.toThrow('no longer open')
  })

  test('the answer is left for the bot in the same step that closes the card, and is delivered once', async () => {
    const id = await addServer('fourth')

    await agentConversations().updateOne({ sessionId }, {
      $push: {
        inputRequests: {
          id: 'card-4',
          category: 'preference',
          question: 'Connect your MCP server?',
          options: ["I'll connect it in the app", 'Not now'],
          mexericaConnect: {},
          status: 'open',
          askedAt: new Date(),
        },
      },
    } as never)
    // The server stops right after the conclusion: nothing woke the bot.
    await expect(answer('card-4', id, [botA], true)).rejects.toThrow('could not be woken')
    const waiting = async () =>
      ((await getConversation(sessionId, userId, teamId))!.waitingAnswers ?? []).filter(
        (entry) => entry.requestId === 'card-4',
      )

    expect(await ids(botA)).toContain(id)
    expect((await waiting()).map((entry) => entry.message.renderedText)).toEqual([
      expect.stringContaining('Bots verified as enabled: 1.'),
    ])
    const conversation = (await getConversation(sessionId, userId, teamId))!

    await deliver({ conversation, requestId: 'card-4', teamId }, turn)
    expect(turns).toEqual([])
    expect(await waiting()).toHaveLength(1)
    offline = false
    await Promise.all([
      deliver({ conversation, requestId: 'card-4', teamId }, turn),
      deliver({ conversation, requestId: 'card-4', teamId }, turn),
    ])
    expect(turns).toEqual([expect.stringContaining('Bots verified as enabled: 1.')])
    expect(await waiting()).toEqual([])
  })

  test('the asking Bot gets the server with the effects saved for it, and each later save decides anew', async () => {
    const id = await addServer('fifth')
    const pair = { teamId, botId: sessionId, connection: `mcp:${id}` }
    const save = (effects: ('read' | 'edit')[], revision: number) =>
      mongoConnectionPolicyStore.save(pair, { mode: 'selected', effects }, revision, userId)
    const allows = async (effect: 'read' | 'edit') =>
      decideConnectionAction(await mongoConnectionPolicyStore.read(pair), {
        effects: [effect],
        verified: true,
      }).allowed

    await agentConversations().updateOne({ sessionId }, {
      $push: {
        inputRequests: {
          id: 'card-5',
          category: 'preference',
          question: 'Connect your MCP server?',
          mexericaConnect: {},
          status: 'open',
          askedAt: new Date(),
        },
      },
    } as never)
    await save(['read'], 0)
    const answered = await answerChatConnect(
      {
        sessionId,
        requestId: 'card-5',
        connection: pair.connection,
        botIds: [sessionId],
        userId,
        teamId,
        role: 'ADMINISTRATOR',
      },
      {
        ...defaultChatAnswerDeps,
        ownBot: async () => true,
        managedConnections,
        store: mongoConnectionPolicyStore,
        publish: async (args) => {
          await args.answer(left('card-5'))
        },
      },
    )

    expect(answered.forThisBot).toBe(true)
    expect(await ids(sessionId)).toContain(id)
    expect([await allows('read'), await allows('edit')]).toEqual([true, false])
    await save(['edit'], 1)
    expect([await allows('read'), await allows('edit')]).toEqual([false, true])
  })
})
