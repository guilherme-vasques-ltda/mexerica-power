import { afterAll, beforeAll, describe, expect, setSystemTime, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { setConversationPreviewContext } from '@/lib/agent/db/conversations'
import { getCompactionSummary } from '@/lib/agent/db/maintenance'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { mintPreviewMcpToken, verifyPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'
import { revokeToken } from '@/lib/internal-token/revocation'

import { withMexericaAiModels } from './ai-gateway-early'
import { createMexericaAiRoutes } from './ai-gateway-routes'
import { aiGatewayUsage, mongoAiGatewayStore } from './ai-gateway-store'
import {
  MEXERICA_AI_IMAGE_MODELS_ENV,
  MEXERICA_AI_MODELS_ENV,
  MEXERICA_AI_TOKEN_ENV,
  beginMexericaAiTurn,
  mayStartMexericaAiTurn,
  mintMexericaAiTurnToken,
  turnCaller,
  verifyMexericaAiTurnToken,
  withMexericaAiTurn,
} from './ai-gateway-turn'

const POWER_TEAM = new ObjectId()
const FREE_TEAM = new ObjectId()
const OWNER = new ObjectId().toHexString()
const ALICE = new ObjectId().toHexString()
const BOB = new ObjectId().toHexString()
const STRANGER = new ObjectId().toHexString()
const SHARED = `mexerica-ai-shared-${POWER_TEAM.toHexString()}`
const BOT = `mexerica-ai-bot-${POWER_TEAM.toHexString()}`
const IDLE = `mexerica-ai-idle-${POWER_TEAM.toHexString()}`

/** Activates a turn the way a turn starts: the whole turn context is replaced. */
const activate = (sessionId: string, key: string) =>
  setConversationPreviewContext(sessionId, POWER_TEAM.toHexString(), { activeTurnKey: key })
/** A new execution: it activates `key`, then records its nonce. */
const begin = async (sessionId: string, key = 'turn-1') => {
  await activate(sessionId, key)

  return beginMexericaAiTurn(sessionId, OWNER, key, true)
}
/** One execution's token: a new execution under `key` unless it already holds `nonce`. */
const turn = async (args: {
  sender: string
  sessionId: string
  human?: boolean
  teamId?: ObjectId
  key?: string
  nonce?: string
}) => {
  const turnKey = args.key ?? 'turn-1'
  const token = await mintMexericaAiTurnToken({
    actorUserId: args.sender,
    ownerUserId: OWNER,
    sessionId: args.sessionId,
    teamId: (args.teamId ?? POWER_TEAM).toHexString(),
    humanTurn: args.human,
    turnKey,
    nonce: args.nonce ?? (await begin(args.sessionId, turnKey)),
  })

  if (!token) throw new Error('no active turn')

  return token
}
const setTurn = (sessionId: string, key: string | null) =>
  agentConversations().updateOne(
    { sessionId },
    key
      ? { $set: { 'claudeCodePreviewContext.activeTurnKey': key } }
      : { $unset: { 'claudeCodePreviewContext.activeTurnKey': '' } },
  )
const callerOf = async (token: string) => turnCaller(`Bearer ${token}`)
const refused = async (token: string) => {
  const error = await callerOf(token).then(
    () => null,
    (caught: unknown) => caught as { status?: number },
  )

  return error?.status
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('IA do Mexerica turn identity on MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
    const now = new Date()
    const member = (userId: string) => ({
      userId: new ObjectId(userId),
      role: 'EDITOR',
      joinedAt: now,
    })

    await teams().insertMany([
      {
        _id: POWER_TEAM,
        name: 'Power team',
        avatarUrl: '',
        ownerID: new ObjectId(OWNER),
        contactEmails: [],
        members: [OWNER, ALICE, BOB].map(member),
        billing: { plan: 'power' },
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: FREE_TEAM,
        name: 'Free team',
        avatarUrl: '',
        ownerID: new ObjectId(ALICE),
        contactEmails: [],
        members: [ALICE, OWNER].map(member),
        createdAt: now,
        updatedAt: now,
      },
    ] as never)
    const conversation = {
      teamId: POWER_TEAM.toHexString(),
      userId: OWNER,
      firstMessage: '',
      messageCount: 0,
      createdAt: now,
      lastActiveAt: now,
      claudeCodePreviewContext: { activeTurnKey: 'turn-1' },
    }

    await agentConversations().insertMany([
      { ...conversation, sessionId: SHARED, title: 'Shared', participantIds: [ALICE] },
      { ...conversation, sessionId: BOT, title: 'Acme Bot', avatar: '07-ada' },
      { ...conversation, sessionId: IDLE, title: 'Idle', claudeCodePreviewContext: {} },
    ] as never)
  })

  afterAll(async () => {
    await agentConversations().deleteMany({ sessionId: { $in: [SHARED, BOT, IDLE] } })
    await teams().deleteMany({ _id: { $in: [POWER_TEAM, FREE_TEAM] } })
    await closeDb()
  })

  test('prunes repeat POSTs for an active turn without writing transcript parts or a summary', async () => {
    const sessionId = SHARED
    const token = await turn({ sender: ALICE, sessionId, human: true })
    const long = 'leitura original 🍊 '.repeat(7_000)
    const content = JSON.stringify({ messages: [{ index: 1, text: long }] }, null, 2)
    const filter = { sessionId, userId: OWNER }
    const now = new Date()

    await agentMessages().insertOne({
      ...filter,
      messageId: 'l2-history',
      index: 0,
      role: 'assistant',
      createdAt: now,
      updatedAt: now,
      parts: [
        {
          type: 'tool-channel_read',
          toolCallId: 'a',
          state: 'output-available',
          input: {},
          output: content,
        },
      ],
    })

    try {
      const sent: string[] = []
      const upstream = ((_: unknown, init?: RequestInit) => {
        if (typeof init?.body === 'string') sent.push(init.body)

        return Promise.resolve(
          Response.json({ choices: [], usage: { prompt_tokens: 12, completion_tokens: 3 } }),
        )
      }) as typeof fetch
      const routes = createMexericaAiRoutes(
        {
          ...config.mexericaAiGateway,
          enabled: true,
          l2Prune: true,
          url: 'https://gateway.test',
          routes: [{ id: 'm', route: 'private-route' }],
          dailyTokensPerPerson: 100_000,
          estimate: { input: 1, output: 1 },
          maxOutputTokens: 100,
        },
        mongoAiGatewayStore(),
        upstream,
        undefined,
        (payer) => Promise.resolve(payer === ALICE),
        () => Promise.resolve(),
      )
      const messages = Object.freeze(
        ['a', 'b', 'c'].flatMap((id, index) => [
          Object.freeze({
            role: 'assistant',
            tool_calls: Object.freeze([
              Object.freeze({
                id,
                type: 'function',
                function: Object.freeze({ name: 'channel_read', arguments: '{}' }),
              }),
            ]),
          }),
          Object.freeze({
            role: 'tool',
            tool_call_id: id,
            content: index === 0 ? content : 'short',
          }),
        ]),
      )
      const document = () => agentConversations().findOne(filter)
      const transcript = () => agentMessages().find(filter).sort({ index: 1 }).toArray()
      const usage = () => aiGatewayUsage().find({ userId: ALICE }).toArray()
      const before = await document()
      const beforeMessages = await transcript()
      const beforeUsage = await usage()
      const body = JSON.stringify(Object.freeze({ model: 'm', messages }))

      expect(before).not.toBeNull()
      expect(beforeMessages).toHaveLength(1)
      expect(await getCompactionSummary(sessionId, OWNER)).toBeNull()
      for (const _replay of [1, 2]) {
        const response = await routes.request('/v1/chat/completions', {
          method: 'POST',
          headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
          body,
        })

        expect(response.status).toBe(200)
        expect(JSON.stringify({ model: 'm', messages })).toBe(body)
      }
      expect(sent).toHaveLength(2)
      expect(sent[0]).toBe(sent[1])
      expect(sent[0]).toContain('[… trecho intermediário omitido pelo Mexerica …]')
      expect(sent[0]).not.toContain(long)
      expect((JSON.parse(sent[0]!) as { messages: unknown[] }).messages.slice(2)).toEqual(
        messages.slice(2),
      )
      expect(await document()).toEqual(before)
      expect(await transcript()).toEqual(beforeMessages)
      expect(await getCompactionSummary(sessionId, OWNER)).toBeNull()
      expect(await usage()).toHaveLength(beforeUsage.length + 2)
      expect(JSON.stringify(await usage())).not.toContain('leitura original')
    } finally {
      await agentMessages().deleteMany(filter)
      await aiGatewayUsage().deleteMany({ userId: ALICE })
    }
  })

  test('a person who sends the turn pays, in the conversation’s team and plan', async () => {
    expect(await callerOf(await turn({ sender: ALICE, sessionId: SHARED, human: true }))).toEqual({
      userId: ALICE,
      teamId: POWER_TEAM.toHexString(),
      plan: 'power',
      actorUserId: ALICE,
    })
  })

  test('a turn nobody sent counts for the conversation’s owner', async () => {
    for (const sender of [OWNER, ALICE]) {
      expect(await callerOf(await turn({ sender, sessionId: SHARED }))).toMatchObject({
        userId: OWNER,
        teamId: POWER_TEAM.toHexString(),
      })
    }
  })

  test('a Bot called by anyone in its team counts for the Bot’s owner', async () => {
    for (const sender of [OWNER, BOB]) {
      expect(await callerOf(await turn({ sender, sessionId: BOT, human: true }))).toEqual({
        userId: OWNER,
        teamId: POWER_TEAM.toHexString(),
        plan: 'power',
        actorUserId: sender,
        botId: BOT,
      })
    }
  })

  test('an actor outside the Bot’s team is refused, even though its owner would pay', async () => {
    expect(await refused(await turn({ sender: STRANGER, sessionId: BOT, human: true }))).toBe(403)
    const token = await turn({ sender: BOB, sessionId: BOT, human: true })
    const bob = { userId: new ObjectId(BOB) }

    await teams().updateOne({ _id: POWER_TEAM }, { $pull: { members: bob } } as never)
    try {
      expect(await refused(token)).toBe(403)
    } finally {
      await teams().updateOne({ _id: POWER_TEAM }, {
        $push: { members: { ...bob, role: 'EDITOR', joinedAt: new Date() } },
      } as never)
    }
  })

  test('the conversation token alone cannot spend, and the turn token works nowhere else', async () => {
    const conversationToken = await mintPreviewMcpToken({
      userId: ALICE,
      conversationOwnerUserId: OWNER,
      sessionId: SHARED,
      teamId: POWER_TEAM.toHexString(),
      apiOrigin: 'http://backend.test',
      humanTurn: true,
    })
    const turnToken = await turn({ sender: ALICE, sessionId: SHARED, human: true })

    expect(await refused(conversationToken)).toBe(403)
    expect(verifyPreviewMcpToken(turnToken)).toBeNull()
    expect(verifyMexericaAiTurnToken(turnToken)).toMatchObject({ sid: SHARED, trn: 'turn-1' })
  })

  test('a turn token stops working when its turn ends or another begins', async () => {
    const token = await turn({ sender: ALICE, sessionId: SHARED, human: true })

    try {
      await setTurn(SHARED, null)
      expect(await refused(token)).toBe(403)
      await setTurn(SHARED, 'turn-2')
      expect(await refused(token)).toBe(403)
      expect(
        await callerOf(
          await turn({ sender: ALICE, sessionId: SHARED, human: true, key: 'turn-2' }),
        ),
      ).toEqual(expect.objectContaining({ userId: ALICE }))
    } finally {
      await setTurn(SHARED, 'turn-1')
    }
  })

  test('no token is minted without an active turn, nor with the feature off', async () => {
    const ref = {
      actorUserId: OWNER,
      ownerUserId: OWNER,
      sessionId: IDLE,
      teamId: POWER_TEAM.toHexString(),
      turnKey: 'turn-1',
    }

    expect(await beginMexericaAiTurn(IDLE, OWNER, 'turn-1', true)).toBeUndefined()
    expect(await beginMexericaAiTurn(SHARED, OWNER, 'turn-1', false)).toBeUndefined()
    expect(await mintMexericaAiTurnToken(ref)).toBeNull()
    expect(
      await mintMexericaAiTurnToken({ ...ref, sessionId: SHARED, nonce: 'guessed' }),
    ).toBeNull()
    expect(await withMexericaAiTurn({ runtimeEnv: { A: '1' } }, ref, true)).toEqual({
      runtimeEnv: { A: '1' },
    })
    const shared = {
      ...ref,
      actorUserId: ALICE,
      sessionId: SHARED,
      humanTurn: true,
      nonce: await begin(SHARED),
    }

    expect(await withMexericaAiTurn({ runtimeEnv: { A: '1' } }, shared, false)).toEqual({
      runtimeEnv: { A: '1' },
    })
    const memoryOnly = [{ id: 'memoria', route: 'openrouter/meta/muse-ember-1.1' }]

    expect(await withMexericaAiTurn({ runtimeEnv: { A: '1' } }, shared, true, memoryOnly)).toEqual({
      runtimeEnv: { A: '1' },
    })
    const on = await withMexericaAiTurn<{ runtimeEnv: Record<string, string> }>(
      { runtimeEnv: { A: '1' } },
      shared,
      true,
      [
        { id: 'mexerica', route: 'dynamic/mexerica' },
        { id: 'fast', route: 'dynamic/fast' },
        { id: 'memoria', route: 'openrouter/meta/muse-ember-1.1' },
      ],
    )

    expect(on.runtimeEnv[MEXERICA_AI_MODELS_ENV]).toBe('mexerica,fast')

    expect(await callerOf(on.runtimeEnv[MEXERICA_AI_TOKEN_ENV] ?? '')).toMatchObject({
      userId: ALICE,
    })
  })

  test('an agent opened ahead of its turn knows the models and holds no permission to spend', async () => {
    const access = { runtimeEnv: { A: '1' } }
    const own = { actorUserId: OWNER, ownerUserId: OWNER, sessionId: BOT }
    const routes = [{ id: 'mexerica', route: 'dynamic/mexerica', images: true as const }]
    const early = (owner: string) =>
      withMexericaAiModels<{ runtimeEnv: Record<string, string> }>(
        access,
        own,
        (turn) => mayStartMexericaAiTurn(turn, true, (id) => Promise.resolve(id === owner)),
        routes,
      )

    expect((await early(OWNER)).runtimeEnv).toEqual({
      A: '1',
      [MEXERICA_AI_MODELS_ENV]: 'mexerica',
      [MEXERICA_AI_IMAGE_MODELS_ENV]: 'mexerica',
    })
    expect(await early(ALICE)).toBe(access)
  })

  test('a turn is offered only when whoever pays for it has the right', async () => {
    const only = (id: string) => (userId: string) => Promise.resolve(userId === id)
    const sent = { actorUserId: ALICE, ownerUserId: OWNER, humanTurn: true }

    expect(await mayStartMexericaAiTurn({ ...sent, sessionId: SHARED }, true, only(ALICE))).toBe(
      true,
    )
    expect(await mayStartMexericaAiTurn({ ...sent, sessionId: SHARED }, true, only(OWNER))).toBe(
      false,
    )
    expect(await mayStartMexericaAiTurn({ ...sent, sessionId: BOT }, true, only(OWNER))).toBe(true)
    expect(await mayStartMexericaAiTurn({ ...sent, sessionId: BOT }, true, only(ALICE))).toBe(false)
    expect(await mayStartMexericaAiTurn({ ...sent, sessionId: SHARED }, false, only(ALICE))).toBe(
      false,
    )
    expect(await mayStartMexericaAiTurn({ ...sent, sessionId: 'gone' }, true, only(ALICE))).toBe(
      false,
    )
  })

  test('refuses a token for another team, a stranger, a revoked turn or no turn at all', async () => {
    expect(
      await refused(
        await turn({ sender: ALICE, sessionId: SHARED, human: true, teamId: FREE_TEAM }),
      ),
    ).toBe(403)
    expect(await refused(await turn({ sender: STRANGER, sessionId: SHARED, human: true }))).toBe(
      403,
    )
    expect(await refused(await turn({ sender: BOB, sessionId: SHARED, human: true }))).toBe(403)
    expect(await refused('app-session-token')).toBe(403)
    const revoked = await turn({ sender: ALICE, sessionId: SHARED, human: true })
    const claims = verifyMexericaAiTurnToken(revoked)

    await revokeToken(claims?.jti ?? '', claims?.exp ?? 0, 'test')
    expect(await refused(revoked)).toBe(401)
  })
  test('a repeated correlation id never revives the earlier token, before or after the new execution records its nonce', async () => {
    const first = await begin(SHARED)
    const early = await turn({ sender: ALICE, sessionId: SHARED, human: true, nonce: first })
    const renewEarly = () =>
      mintMexericaAiTurnToken({
        actorUserId: ALICE,
        ownerUserId: OWNER,
        sessionId: SHARED,
        teamId: POWER_TEAM.toHexString(),
        humanTurn: true,
        turnKey: 'turn-1',
        nonce: first,
      })

    expect(await callerOf(early)).toMatchObject({ userId: ALICE })
    await activate(SHARED, 'turn-1')
    expect(await refused(early)).toBe(403)
    expect(await renewEarly()).toBeNull()
    const second = await beginMexericaAiTurn(SHARED, OWNER, 'turn-1', true)

    expect(second).toBeString()
    expect(second).not.toBe(first)
    expect(await beginMexericaAiTurn(SHARED, OWNER, 'turn-1', true)).toBeUndefined()
    expect(await refused(early)).toBe(403)
    expect(await renewEarly()).toBeNull()
    expect(
      await callerOf(await turn({ sender: ALICE, sessionId: SHARED, human: true, nonce: second })),
    ).toMatchObject({ userId: ALICE })
  })

  test('when the turn is never cleared, another replica refuses its token just after 3 minutes', async () => {
    const start = Date.now()
    const nonce = await begin(SHARED)
    const token = await turn({ sender: ALICE, sessionId: SHARED, human: true, nonce })

    try {
      setSystemTime(start + 60 * 1000)
      const renewed = await turn({ sender: ALICE, sessionId: SHARED, human: true, nonce })

      setSystemTime(start + 179 * 1000)
      expect(await callerOf(token)).toMatchObject({ userId: ALICE })
      setSystemTime(start + 181 * 1000)
      expect(await refused(token)).toBe(403)
      expect(await callerOf(renewed)).toMatchObject({ userId: ALICE })
      setSystemTime(start + 242 * 1000)
      expect(await refused(renewed)).toBe(403)
    } finally {
      setSystemTime()
    }
  })
})
