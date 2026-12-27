import { randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { startConversationTurn } from '@/lib/agent/conversation-turn'
import { systemSender } from '@/lib/agent/message-metadata'
import {
  buildPendingUserMessage,
  clearPendingUserMessages,
  enqueuePendingUserMessage,
} from '@/lib/agent/pending-messages'
import { listPendingUserMessages } from '@/lib/agent/pending-queue'
import { startQueuedTurn } from '@/lib/agent/queued-turn'
import {
  agentRuns,
  claimAgentRunForSession,
  hasActiveAgentRunForSession,
} from '@/lib/agent/run-admission'
import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { agentDevices } from '@/lib/agent/devices/store'
import { installTurnRunner, resetTurnRunner } from '@/lib/agent/turn-runner'
import { mintPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { useRedis } from '@/lib/test/doubles/redis'
import { useTokenRevocation } from '@/lib/test/doubles/token-revocation'
import { BERGA_SOURCE } from '@/mexerica/berga/marker'
import { agent } from '@/routes/agent'
import { preparePreviewTurn } from '@/routes/agent/chat-preview-prepare'
import { claimAgentRunOrEnqueue } from '@/routes/agent/claim-or-enqueue'
import { createAgentRun } from '@/routes/agent/run-registry'
import { agentSessions } from '@/routes/agent-sessions'

import { captureReplyOrigin } from './reply-origin'
import { ENGINE, engineReport } from './report'

import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'
import type { TriggerRunParams } from '@/lib/agent/turn-runner'
import type { AgentRun } from '@/routes/agent/types'
import type { ChatGrant } from './actions'

useRedis({ redisEnabled: () => false, withRedis: () => Promise.resolve(null) })
useTokenRevocation({ isTokenRevoked: () => Promise.resolve(false) })

const owner = new ObjectId().toHexString()
const colleague = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const otherTeamId = new ObjectId().toHexString()
const deviceId = 'fixture'
const instanceId = `engine-${randomUUID()}`
const runtimeId = localRuntimeId({ userId: owner, deviceId, provider: ENGINE, instanceId })
const app = new Hono().route('/agent', agent).onError(errorHandler)
const wasEnabled = config.mexericaEngineEnabled
const answer = 'The library opens at noon.'

type Mint = Parameters<typeof mintPreviewMcpToken>[0]
type Woken = { args: Mint; grant: ChatGrant; run: AgentRun; bearer: string }
type Fixture = { bot: string; chat: string; post: string; session: string }

async function http(bearer: string, path: string, body?: object) {
  return app.request(`/agent${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      authorization: `Bearer ${bearer}`,
      'content-type': 'application/json',
      'x-nuphos-team-id': teamId,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
}

async function tool(
  { sessionId, teamId: team }: Pick<Mint, 'sessionId' | 'teamId'>,
  bearer: string,
  name: string,
  args: object,
) {
  const response = await agentSessions.request(`/${sessionId}/teams/${team}/mcp-tools`, {
    method: 'POST',
    headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  })
  const body = (await response.json()) as {
    result?: { isError?: boolean; structuredContent?: unknown; content?: { text: string }[] }
  }

  return { status: response.status, result: body.result }
}

const wakes: Promise<Woken>[] = []
let awaited = Promise.withResolvers<Woken>()

async function wake(params: TriggerRunParams): Promise<Woken> {
  const { sessionId } = params
  const turn = randomUUID()
  const run = createAgentRun(owner, sessionId, randomUUID(), undefined, {
    channelIds: params.channelIds,
    channelWoken: params.channelWoken,
  })

  agentRuns.set(run.key, run)
  const { accessOptions } = await preparePreviewTurn(
    {
      run,
      sessionId,
      teamId,
      userId: owner,
      actorUserId: params.userId,
      origin: params.origin ?? 'user',
      scheduledTriggerId: params.scheduledTriggerId,
      locale: 'en-US',
      firstMessage: params.firstMessage,
      endpoint: { provider: ENGINE, runtimeId, url: 'wss://engine.invalid', authKey: '' },
      messages: params.messages,
    },
    turn,
  )
  const grant = accessOptions.engine

  if (!grant) throw new Error('Expected an engine grant.')
  const args = {
    userId: owner,
    teamId,
    sessionId,
    conversationOwnerUserId: owner,
    apiOrigin: 'https://test.invalid',
    engine: grant,
    turnKey: turn,
    turnOrigin: accessOptions.turnOrigin,
  }

  return { args, grant, run, bearer: await mintPreviewMcpToken(args) }
}

const posts = (chat: string) =>
  agentMessages().find({ sessionId: chat }).sort({ index: 1 }).toArray()

async function setup(): Promise<Fixture> {
  const session = await createUserSession(owner)
  const bot = randomUUID()
  const now = new Date()

  await agentConversations().insertOne({
    sessionId: bot,
    userId: owner,
    teamId,
    avatar: 'bot',
    title: 'Library Bot',
    firstMessage: '',
    createdAt: now,
    lastActiveAt: now,
    messageCount: 0,
    generalAccess: 'none',
    agentRuntime: ENGINE,
    runtimeId,
  })
  const created = await http(session, '/channels', { teamId })

  expect(created.status).toBe(201)
  const { sessionId: chat } = (await created.json()) as { sessionId: string }

  expect(
    (await http(session, `/conversations/${chat}/agents`, { teamId, sessionId: bot })).status,
  ).toBe(200)

  return { bot, chat, session, post: randomUUID() }
}

async function say({ chat, post }: Fixture, bearer: string) {
  awaited = Promise.withResolvers<Woken>()
  const sent = await http(bearer, `/conversations/${chat}/channel-messages`, {
    teamId,
    id: post,
    text: 'When does the library open?',
  })

  expect(sent.status).toBe(201)

  return awaited.promise
}

async function refused(woken: Woken, chat: string, bearer = woken.bearer, team = teamId) {
  const before = (await posts(chat)).length

  for (const [name, args] of [
    ['channel_post', { channelId: chat, text: answer }],
    ['channel_read', { channelId: chat }],
  ] as const) {
    const { status, result } = await tool({ ...woken.args, teamId: team }, bearer, name, args)

    if (status === 200) expect(result).toHaveProperty('isError', true)
    else expect([401, 403, 404]).toContain(status)
  }
  expect(await posts(chat)).toHaveLength(before)
}

describe.skipIf(!process.env.TEST_MONGODB_URI)(
  'Engine • 1:1 chat of an owner and their Bot',
  () => {
    beforeAll(async () => {
      if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/iu.test(config.mongoDb))
        throw new Error('Use an isolated test database')
      config.mexericaEngineEnabled = true
      await connectDb()
      const now = new Date()

      for (const id of [owner, colleague])
        await users().insertOne({
          _id: new ObjectId(id),
          name: id,
          username: id,
          email: `${id}@example.invalid`,
          language: 'en',
          avatarURL: '',
          createdAt: now,
          updatedAt: now,
        })
      for (const id of [teamId, otherTeamId])
        await teams().insertOne({
          _id: new ObjectId(id),
          name: 'Engine',
          avatarUrl: '',
          ownerID: new ObjectId(owner),
          contactEmails: [],
          createdAt: now,
          updatedAt: now,
          members: [owner, colleague].map((userId) => ({
            userId: new ObjectId(userId),
            joinedAt: now,
            role: 'EDITOR' as const,
          })),
        })
    })
    beforeEach(() => {
      installTurnRunner({
        claimAgentRunOrEnqueue: async () => ({ mode: 'run', release: () => {}, carried: [] }),
        runAgentForTrigger: async (params) => {
          const woken = wake(params)

          wakes.push(woken)
          awaited.resolve(woken)
          await woken

          return { status: 'completed' }
        },
      })
    })
    afterEach(async () => {
      resetTurnRunner()
      for (const woken of wakes.splice(0)) {
        const { run } = await woken

        agentRuns.delete(run.key)
        await run.releaseOwnership()
      }
      await agentMessages().deleteMany({ userId: owner })
      await agentConversations().deleteMany({ userId: { $in: [owner, colleague] } })
    })
    afterAll(async () => {
      config.mexericaEngineEnabled = wasEnabled
      const ids = [owner, colleague]

      await userSessions().deleteMany({ userId: { $in: ids } })
      await users().deleteMany({ _id: { $in: ids.map((id) => new ObjectId(id)) } })
      await teams().deleteMany({
        _id: { $in: [teamId, otherTeamId].map((id) => new ObjectId(id)) },
      })
      await closeDb()
    })

    test('the Bot reads the chat and its reply reaches the owner', async () => {
      const fixture = await setup()
      const { chat, bot, session } = fixture
      const woken = await say(fixture, session)

      expect(woken.grant.channels).toEqual([chat])
      const read = await tool(woken.args, woken.bearer, 'channel_read', { channelId: chat })

      expect(read.result?.structuredContent).toMatchObject({
        messages: [{ text: expect.stringContaining('When does the library open?') }],
      })
      const posted = await tool(woken.args, woken.bearer, 'channel_post', {
        channelId: chat,
        text: answer,
      })

      expect(posted.result?.structuredContent).toEqual({ posted: true })
      const authorized = await tool(woken.args, woken.bearer, 'engine_authorize', { runtimeId })

      expect(authorized.result?.structuredContent).toEqual({ authorized: true })
      const seen = await http(session, `/conversations/${chat}?teamId=${teamId}`)

      expect(seen.status).toBe(200)
      expect(JSON.stringify(await seen.json())).toContain(answer)
      expect((await posts(chat)).at(-1)?.metadata?.sender).toMatchObject({ type: 'agent', id: bot })
    })

    test('the exact reply model is kept on the server even after a new pick', async () => {
      const fixture = await setup()
      const { chat, bot, session } = fixture
      const woken = await say(fixture, session)
      const origin = { botSessionId: bot, model: 'current', runtimeId, managed: false }

      await captureReplyOrigin(
        {
          conversationId: bot,
          teamId,
          userId: owner,
          turnOrigin: 'trigger',
          turnKey: woken.grant.turn,
          endpoint: { provider: ENGINE, engineKind: 'card', runtimeId, url: '', authKey: '' },
        },
        'native-session',
        origin.model,
        {
          getSessionConfigOptions: () => {
            throw new Error('Model was already selected')
          },
        },
      )
      await agentConversations().updateOne(
        { sessionId: bot },
        { $set: { initialSessionConfig: { model: 'next' } } },
      )
      const post = { channelId: chat, text: answer }
      const fake = await tool(woken.args, woken.bearer, 'channel_post', {
        ...post,
        replyOrigin: { ...origin, managed: true },
      })

      expect(fake.result?.isError).toBe(true)
      const posted = await tool(woken.args, woken.bearer, 'channel_post', post)

      expect(posted.result?.structuredContent).toEqual({ posted: true })
      const message = (await posts(chat)).at(-1)

      expect(message?.replyOrigin).toEqual(origin)
      expect(message?.metadata).not.toHaveProperty('replyOrigin')
      const seen = await http(session, `/conversations/${chat}?teamId=${teamId}`)
      const body = JSON.stringify(await seen.json())

      expect(body).toContain(answer)
      expect(body).not.toContain('replyOrigin')
    })

    test('only reading and replying open up', async () => {
      const fixture = await setup()
      const woken = await say(fixture, fixture.session)

      for (const [name, args] of [
        ['request_user_decision', { title: 'Go?', body: 'Choose.', options: ['Yes', 'No'] }],
        ['update_self', { instructions: 'Short answers.' }],
        ['engine_plan_capabilities', { versions: [1] }],
        ['plugin_propose', {}],
        ['plugin_destinations', {}],
        ['local_exec', {}],
      ] as const)
        expect((await tool(woken.args, woken.bearer, name, args)).result?.content?.[0]?.text).toBe(
          `Unknown tool: ${name}`,
        )
    })

    test('a group with the same Bot neither gets the reply nor blocks the 1:1 chat', async () => {
      const fixture = await setup()
      const made = await http(fixture.session, '/channels', { teamId, group: true })
      const { sessionId: group } = (await made.json()) as { sessionId: string }

      await http(fixture.session, `/conversations/${group}/agents`, {
        teamId,
        sessionId: fixture.bot,
      })
      const woken = await say(fixture, fixture.session)

      await refused(woken, group)
      const reply = { channelId: fixture.chat, text: answer }

      expect(
        (await tool(woken.args, woken.bearer, 'channel_post', reply)).result?.structuredContent,
      ).toEqual({ posted: true })
      await refused(
        await say({ ...fixture, chat: group, post: randomUUID() }, fixture.session),
        group,
      )
    })

    const rooms: Record<string, Partial<AgentConversation>> = {
      'a group': { group: true },
      'a chat with another person': { participantIds: [owner, colleague] },
      'a chat of another person': { userId: colleague },
      'a chat of another team': { teamId: otherTeamId },
      'a chat the team can open': { generalAccess: 'view' },
      'a chat with a second Bot': { agentSessionIds: [randomUUID(), randomUUID()] },
      'a chat mirrored outside the app': { external: 'slack' },
      'an archived chat': { archivedAt: new Date() },
    }

    for (const [label, patch] of Object.entries(rooms))
      test(`refuses ${label}`, async () => {
        const fixture = await setup()
        const woken = await say(fixture, fixture.session)
        const agentSessionIds = patch.agentSessionIds && [fixture.bot, ...patch.agentSessionIds]

        await agentConversations().updateOne(
          { sessionId: fixture.chat },
          { $set: { ...patch, ...(agentSessionIds ? { agentSessionIds } : {}) } },
        )
        await refused(woken, fixture.chat)
      })

    const bots: Record<string, Partial<AgentConversation>> = {
      'another person’s Bot': { userId: colleague },
      'a Bot of another team': { teamId: otherTeamId },
      'a public Bot': { public: true },
      'a Bot the team can open': { generalAccess: 'view' },
      'a Bot with another person': { participantIds: [colleague] },
      'an archived Bot': { archivedAt: new Date() },
      'a delegated Bot': { delegation: { requestId: randomUUID(), promptHash: 'fixture' } },
      Berga: { metadata: { source: BERGA_SOURCE } },
      'a Bot moved to another computer': { runtimeId: runtimeId.replace('fixture', 'other') },
    }

    for (const [label, patch] of Object.entries(bots))
      test(`refuses ${label}`, async () => {
        const fixture = await setup()
        const woken = await say(fixture, fixture.session)

        await agentConversations().updateOne({ sessionId: fixture.bot }, { $set: patch })
        await refused(woken, fixture.chat)
      })

    const turns: Record<string, Record<string, unknown>> = {
      'a scheduled turn': { activeScheduledTriggerId: randomUUID() },
      'a turn without the post that woke it': { notebookSource: undefined },
      'a turn woken by another post': { 'notebookSource.messageId': randomUUID() },
      'a turn woken in another chat': { 'notebookSource.channelId': randomUUID() },
      'a turn of another run': { 'notebookSource.streamId': randomUUID() },
      'a turn that ended': { activeTurnKey: randomUUID() },
      'a turn of another origin': { activeTurnOrigin: 'user' },
    }

    for (const [label, patch] of Object.entries(turns))
      test(`refuses ${label}`, async () => {
        const fixture = await setup()
        const woken = await say(fixture, fixture.session)
        const [[key, value]] = Object.entries(patch) as [[string, unknown]]
        const field = `claudeCodePreviewContext.${key}`

        await agentConversations().updateOne(
          { sessionId: fixture.bot },
          value === undefined ? { $unset: { [field]: '' } } : { $set: { [field]: value } },
        )
        await refused(woken, fixture.chat)
      })

    const authors: Record<string, Partial<Record<string, unknown>>> = {
      'a post by another person': { 'metadata.sender.id': colleague },
      'a post by a Bot': { 'metadata.sender.type': 'agent' },
      'a post without a signed-in session': { signedInPostId: randomUUID() },
      'a post by a script': { 'metadata.cliTokenId': 'fixture' },
      'a post of unknown origin': { 'metadata.unattested': true },
    }

    for (const [label, patch] of Object.entries(authors))
      test(`refuses ${label}`, async () => {
        const fixture = await setup()
        const woken = await say(fixture, fixture.session)

        await agentMessages().updateOne(
          { sessionId: fixture.chat, messageId: fixture.post },
          { $set: patch as Partial<AgentMessage> },
        )
        await refused(woken, fixture.chat)
      })

    test('refuses a run that ended, changed actor or answers other chats', async () => {
      const fixture = await setup()
      const woken = await say(fixture, fixture.session)
      const { run } = woken
      const { channelIds } = run
      const trace = {
        requestId: woken.args.turnKey ?? '',
        sessionId: fixture.bot,
        teamId,
        streamId: run.streamId,
        route: '/agent/chat',
        method: 'POST',
      }

      for (const channels of [[], [randomUUID()], [fixture.chat, randomUUID()]]) {
        run.channelIds = channels
        await refused(woken, fixture.chat)
      }
      run.channelIds = channelIds
      run.trace = { ...trace, userId: colleague }
      await refused(woken, fixture.chat)
      run.trace = undefined
      run.done = true
      await refused(woken, fixture.chat)
    })

    test('refuses a credential for another person, team, turn, origin or chat', async () => {
      const fixture = await setup()
      const woken = await say(fixture, fixture.session)
      const { args, grant } = woken

      for (const change of [
        { userId: colleague },
        { userId: colleague, conversationOwnerUserId: colleague },
        { turnKey: undefined },
        { turnKey: randomUUID() },
        { turnOrigin: undefined },
        { turnOrigin: 'user' },
        { engine: undefined },
        { engine: { ...grant, turn: randomUUID() } },
        { engine: { ...grant, channels: [] } },
        { engine: { ...grant, channels: [randomUUID()] } },
        { engine: { ...grant, channels: [fixture.chat, randomUUID()] } },
        { engine: { ...grant, runtime: runtimeId.replace('fixture', 'other') } },
      ] satisfies Partial<Mint>[])
        await refused(woken, fixture.chat, await mintPreviewMcpToken({ ...args, ...change }))
      await refused(
        woken,
        fixture.chat,
        await mintPreviewMcpToken({ ...args, teamId: otherTeamId }),
        otherTeamId,
      )
    })

    test('a computer that also relays private topics keeps the reply', async () => {
      const fixture = await setup()
      const conn = randomUUID()
      const now = new Date()

      await agentDevices().insertOne({
        deviceId,
        userId: owner,
        label: 'Fixture',
        platform: 'linux',
        allowLocalExec: false,
        createdAt: now,
        updatedAt: now,
      })
      await runtimePresenceStore().claim(owner, deviceId, conn, {
        conn,
        seenAt: Date.now(),
        status: {
          agents: {},
          mexericaEngine: engineReport.parse({
            version: 1,
            build: '1.0.0',
            profiles: [
              {
                instanceId,
                label: 'Fixture',
                kind: 'card',
                model: 'fixture',
                models: ['fixture'],
                ready: true,
                botTopicRelay: 1,
              },
            ],
          }),
        },
      })
      try {
        const woken = await say(fixture, fixture.session)

        expect(woken.grant.botTopicRelay).toEqual({ version: 1, scope: 'root' })
        const reply = { channelId: fixture.chat, text: answer }

        expect(
          (await tool(woken.args, woken.bearer, 'channel_post', reply)).result?.structuredContent,
        ).toEqual({ posted: true })
        await agentConversations().updateOne({ sessionId: fixture.chat }, { $set: { group: true } })
        await refused(woken, fixture.chat)
      } finally {
        await runtimePresenceStore().clear(owner, deviceId, conn)
        await agentDevices().deleteMany({ userId: owner })
      }
    })

    test('refuses the chat once the feature is turned off', async () => {
      const fixture = await setup()
      const woken = await say(fixture, fixture.session)

      config.mexericaEngineEnabled = false
      try {
        await refused(woken, fixture.chat)
      } finally {
        config.mexericaEngineEnabled = true
      }
    })

    for (const [position, other] of [
      ['ahead of', 'notice'],
      ['behind', 'notice'],
      ['ahead of', 'instruction'],
      ['behind', 'instruction'],
    ] as const)
      test(`a message queued ${position} another ${other} still gets its reply`, async () => {
        const fixture = await setup()
        const busy = createAgentRun(owner, fixture.bot, randomUUID())

        agentRuns.set(busy.key, busy)
        installTurnRunner({
          claimAgentRunForSession,
          claimAgentRunOrEnqueue,
          hasActiveAgentRunForSession,
          runAgentForTrigger: async (params) => {
            const woken = wake(params)

            wakes.push(woken)
            await woken

            return { status: 'completed' }
          },
        })
        const waiting = () => listPendingUserMessages(owner, fixture.bot)
        const queued = async (count: number) => {
          for (let i = 0; i < 100 && (await waiting()).length < count; i++) await Bun.sleep(20)
          expect(await waiting()).toHaveLength(count)
        }
        const instruction = async () => {
          const message = buildPendingUserMessage({
            renderedText: 'Sort the shelves.',
            source: 'mcp',
            actorUserId: owner,
          })

          expect(await enqueuePendingUserMessage(owner, fixture.bot, message)).toBe(true)
        }
        const notice = async () => {
          const target = await agentConversations().findOne({ sessionId: fixture.bot })
          const { status } = await startConversationTurn(
            {
              userId: owner,
              teamId,
              targetSessionId: fixture.bot,
              messageId: randomUUID(),
              locale: 'en-US',
            },
            target!,
            'A task you follow changed.',
            'agent.resource',
            systemSender('nuphos', 'Nuphos'),
          )

          expect(status).toBe('queued')
        }
        const post = async () => {
          const sent = await http(
            fixture.session,
            `/conversations/${fixture.chat}/channel-messages`,
            { teamId, id: fixture.post, text: 'When does the library open?' },
          )

          expect(sent.status).toBe(201)
        }

        try {
          const add = other === 'notice' ? notice : instruction
          const steps = position === 'behind' ? [add, post] : [post, add]

          for (const [index, step] of steps.entries()) {
            await step()
            await queued(index + 1)
          }
          const inputs: number[] = []

          agentRuns.delete(busy.key)
          await busy.releaseOwnership()
          for (let turn = 0; turn < 2; turn++) {
            await startQueuedTurn(owner, fixture.bot)
            inputs.push((await waiting()).length)
            const woken = await wakes.at(-1)!

            if (woken.grant.channels.length === 0) await refused(woken, fixture.chat)
            else
              expect(
                (
                  await tool(woken.args, woken.bearer, 'channel_post', {
                    channelId: fixture.chat,
                    text: answer,
                  })
                ).result?.structuredContent,
              ).toEqual({ posted: true })
            agentRuns.delete(woken.run.key)
            await woken.run.releaseOwnership()
          }
          expect(inputs).toEqual([1, 0])
          expect(wakes).toHaveLength(2)
          expect(await posts(fixture.chat)).toHaveLength(2)
        } finally {
          agentRuns.delete(busy.key)
          await clearPendingUserMessages(owner, fixture.bot)
        }
      })

    test('an earlier unanswered message is neither answered nor sent again', async () => {
      const fixture = await setup()
      const earlier = await say(fixture, fixture.session)

      agentRuns.delete(earlier.run.key)
      const later = await say({ ...fixture, post: randomUUID() }, fixture.session)

      expect(wakes).toHaveLength(2)
      await refused(earlier, fixture.chat)
      expect(
        (
          await tool(later.args, later.bearer, 'channel_post', {
            channelId: fixture.chat,
            text: answer,
          })
        ).result?.structuredContent,
      ).toEqual({ posted: true })
      expect(await posts(fixture.chat)).toHaveLength(3)
    })
  },
)
