// The four connections of a person that a Bot uses in its own chat (MEP-2109): the calendar, Otto,
// Calendly and Linear, asked through the route its run really calls. The app's session, the chat, its
// wake, the turn and its token are the server's own; the services are simulated, the data fictitious.
import { randomUUID } from 'node:crypto'

import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  setDefaultTimeout,
  spyOn,
  test,
} from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { readsConversation } from '@/lib/agent/db/access'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { clearConversationPreviewTurn } from '@/lib/agent/db/conversations-runtime'
import { createMessageMetadata } from '@/lib/agent/message-attribution'
import { buildPendingUserMessage, enqueuePendingUserMessage } from '@/lib/agent/pending-messages'
import { listPendingUserMessages } from '@/lib/agent/pending-queue'
import { agentRuns } from '@/lib/agent/run-admission'
import { TRIGGER_SENDER_PREFIX } from '@/lib/agent/trigger-missed-runs'
import { installTurnRunner, resetTurnRunner } from '@/lib/agent/turn-runner'
import {
  listPendingPreviewWaits,
  resolvePreviewDecision,
} from '@/lib/claude-code-preview/decision-waiter'
import { mintPreviewMcpToken, verifyPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { useRedis } from '@/lib/test/doubles/redis'
import { useFakeRuntimeRequests } from '@/lib/test/doubles/runtime-request-store'
import { useTokenRevocation } from '@/lib/test/doubles/token-revocation'
import { agent } from '@/routes/agent'
import { agentSessions } from '@/routes/agent-sessions'
import { preparePreviewTurn } from '@/routes/agent/chat-preview-prepare'
import { createAgentRun } from '@/routes/agent/run-registry'

import { BERGA_SOURCE } from './berga/marker'
import { CALENDLY_API } from './calendly/api'
import { fakeCalendly } from './calendly/calendly.fixture'
import { connectAccount as connectCalendly } from './calendly/connect'
import { setAccountBot as allowCalendly } from './calendly/connections'
import { calendlyConnections } from './calendly/store'
import { mongoConnectionPolicyStore } from './connection-policy-store'
import { mongoHumanTurnStore } from './device-apps/human-turn'
import { runtimeCallerScope } from './device-apps/runtime-caller'
import { completeSignIn, finishCallback, startSignIn } from './google-calendar/flow'
import { fakeGoogle } from './google-calendar/google.fixture'
import { googleCalendarConnections, googleCalendarPending } from './google-calendar/store'
import { LINEAR_API } from './linear/api'
import { connectAccount as connectLinear } from './linear/connect'
import { setAccountBot as allowLinear } from './linear/grants'
import { fakeLinear } from './linear/linear.fixture'
import { linearGrants, linearKeys } from './linear/store'
import { OTTO_ENDPOINT } from './otto/client'
import { connectAccount as connectOtto, setAccountBot as allowOtto } from './otto/connections'
import { fakeOtto } from './otto/otto.fixture'
import { ottoConnections } from './otto/store'
import { insertedUnsigned } from './owner-typed'

import type { TriggerRunParams } from '@/lib/agent/turn-runner'
import type { AgentRun } from '@/routes/agent/types'

useFakeRuntimeRequests()
useRedis({ redisEnabled: () => false, withRedis: () => Promise.resolve(null) })
useTokenRevocation({ isTokenRevoked: () => Promise.resolve(false) })

setDefaultTimeout(60_000)

const ana = new ObjectId().toHexString()
const bia = new ObjectId().toHexString()
const caio = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const owner = { teamId, userId: ana, membership: 0 }
const app = new Hono()
  .use('/agent-sessions/*', runtimeCallerScope)
  .route('/agent-sessions', agentSessions)
  .route('/agent', agent)
  .onError(errorHandler)

type Turn = { bot: string; bearer: string }

const runs: AgentRun[] = []
const envs = ['MEXERICA_OTTO_ENCRYPTION_KEY', 'LINEAR_TOKEN_ENCRYPTION_KEY'] as const
const saved = {
  calendar: config.mexericaGoogleCalendar,
  linear: { ...config.byos.linear },
  url: config.agent.publicBackendUrl,
  env: envs.map((name) => process.env[name]),
}
let session = ''
let awaited = Promise.withResolvers<Turn>()

/** One turn of the Bot as the server starts it, and the token its run gets. */
async function start(
  bot: string,
  turn: Pick<Parameters<typeof preparePreviewTurn>[0], 'messages'> &
    Partial<Parameters<typeof preparePreviewTurn>[0]>,
  channelIds?: string[],
): Promise<Turn> {
  const turnKey = randomUUID()
  const run = createAgentRun(ana, bot, randomUUID(), undefined, {
    ...(channelIds ? { channelIds, channelWoken: true } : {}),
  } as never)

  agentRuns.set(run.key, run)
  runs.push(run)
  const { accessOptions } = await preparePreviewTurn(
    {
      run,
      sessionId: bot,
      teamId,
      userId: ana,
      actorUserId: ana,
      origin: 'user',
      locale: 'pt-BR',
      firstMessage: '',
      endpoint: { provider: 'claude-code', runtimeId: 'r', url: 'wss://run.invalid', authKey: '' },
      ...turn,
    } as never,
    turnKey,
  )
  const bearer = await mintPreviewMcpToken({
    userId: ana,
    teamId,
    sessionId: bot,
    conversationOwnerUserId: ana,
    apiOrigin: 'https://test.invalid',
    turnKey,
    turnOrigin: accessOptions.turnOrigin,
    ...(accessOptions.humanTurn ? { humanTurn: true } : {}),
  })

  return { bot, bearer }
}

const http = (path: string, body: object, bearer = session) =>
  app.request(path, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${bearer}`,
      'content-type': 'application/json',
      'x-nuphos-team-id': teamId,
    },
    body: JSON.stringify(body),
  })

async function use({ bot, bearer }: Turn, name: string, args: object = {}) {
  const response = await http(
    `/agent-sessions/${bot}/teams/${teamId}/mcp-tools`,
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
    bearer,
  )

  return JSON.stringify(await response.json())
}

async function newBot(over: object = {}) {
  const sessionId = randomUUID()
  const now = new Date()

  await agentConversations().insertOne({
    sessionId,
    userId: ana,
    teamId,
    avatar: '05-rembrandt',
    title: 'Bot',
    firstMessage: '',
    createdAt: now,
    lastActiveAt: now,
    messageCount: 0,
    generalAccess: 'none',
    agentRuntime: 'claude-code',
    ...over,
  } as never)

  return sessionId
}

/** The 1:1 chat the app opens for a Bot. */
async function chatWith(bot: string, body: object = {}) {
  const made = await http('/agent/channels', { teamId, ...body })
  const { sessionId } = (await made.json()) as { sessionId: string }
  const added = await http(`/agent/conversations/${sessionId}/agents`, { teamId, sessionId: bot })

  expect(added.status).toBe(200)

  return sessionId
}

/** The person writes in the chat, and the Bot wakes for it. */
async function inChat(chat: string, bearer = session) {
  awaited = Promise.withResolvers<Turn>()
  const sent = await http(
    `/agent/conversations/${chat}/channel-messages`,
    { teamId, id: randomUUID(), text: 'Como está a minha semana?' },
    bearer,
  )

  expect(sent.status).toBe(201)

  return awaited.promise
}

/** The person writes in the Bot's own conversation. */
async function typedTo(bot: string) {
  const messageId = randomUUID()
  const nonce = randomUUID()
  const message = {
    id: messageId,
    role: 'user',
    parts: [{ type: 'text', text: 'Como está a minha semana?' }],
    metadata: {
      version: 1,
      source: 'nuphos',
      sentAt: new Date().toISOString(),
      sender: { type: 'user', id: ana, displayName: 'Ana' },
    },
  }

  await agentMessages().insertOne({
    ...message,
    messageId,
    sessionId: bot,
    userId: ana,
    index: await agentMessages().countDocuments({ sessionId: bot }),
    createdAt: new Date(),
  } as never)
  await mongoHumanTurnStore().record(bot, ana, messageId, nonce)
  const turn = await start(bot, { messages: [message], signedIn: true, humanTurn: true } as never)
  const claims = verifyPreviewMcpToken(turn.bearer)!

  await mongoHumanTurnStore().bind(
    { sessionId: bot, userId: ana, messageId, nonce },
    claims.tky!,
    claims.jti!,
  )

  return turn
}

describe.skipIf(!process.env.TEST_MONGODB_URI)(
  'the person’s connections in a Bot’s own chat',
  () => {
    let google: ReturnType<typeof fakeGoogle>
    let otto: ReturnType<typeof fakeOtto>
    let calendly: ReturnType<typeof fakeCalendly>
    let linear: ReturnType<typeof fakeLinear>
    let web: { mockRestore(): void }
    const moved: unknown[] = []

    /** One issue of the simulated Linear, and the statuses it was moved to. */
    function linearIssues(init: RequestInit) {
      const { query = '', variables } = JSON.parse(init.body as string) as {
        query?: string
        variables?: { input?: { stateId?: string } }
      }
      const issue = {
        id: 'uuid-1',
        identifier: 'MEX-123',
        title: 'Issue existente',
        url: 'https://linear.app/exemplo/issue/MEX-123/issue-existente',
        team: { id: 'team-1', name: 'Produto', key: 'MEX' },
        state: { id: 'state-prog', name: 'Em andamento', type: 'started' },
        labels: { nodes: [] },
      }
      const answer = (data: object) => Promise.resolve(Response.json({ data }))

      if (query.includes('LinearIssueWriteContext')) return answer({ issue })
      if (query.includes('LinearTeamStates')) {
        const nodes = [{ id: 'state-back', name: 'Backlog', type: 'backlog', position: 0 }]

        return answer({ workflowStates: { nodes } })
      }
      if (!query.includes('issueUpdate')) return
      moved.push(variables?.input?.stateId)

      return answer({ issueUpdate: { success: true, issue } })
    }

    beforeAll(async () => {
      if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
        throw new Error('Use an isolated Mongo test database')
      await connectDb()
      config.mexericaGoogleCalendar = {
        ...saved.calendar,
        enabled: true,
        clientId: 'test-client.apps.example',
        clientSecret: 'test-secret',
        agentEnabled: false,
        encryptionKey: 'a'.repeat(64),
        encryptionKeyPrevious: undefined,
        encryptionKeyId: 'k1',
      }
      config.agent.publicBackendUrl = 'https://api.example.test'
      Object.assign(config.byos.linear, {
        encryptionKey: 'b'.repeat(64),
        encryptionKeyId: 'default',
      })
      for (const name of envs) process.env[name] = 'b'.repeat(64)
      const now = new Date()

      for (const id of [ana, bia, caio])
        await users().insertOne({
          _id: new ObjectId(id),
          name: id,
          username: id,
          email: `${id}@example.invalid`,
          language: 'pt-BR',
          avatarURL: '',
          createdAt: now,
          updatedAt: now,
        })
      await teams().insertOne({
        _id: new ObjectId(teamId),
        name: 'Equipe de teste',
        avatarUrl: '',
        ownerID: new ObjectId(ana),
        contactEmails: [],
        members: [ana, bia, caio].map((id) => ({
          userId: new ObjectId(id),
          role: id === caio ? ('ADMINISTRATOR' as const) : ('EDITOR' as const),
          joinedAt: new Date(0),
        })),
        createdAt: now,
        updatedAt: now,
      })
      session = await createUserSession(ana)
    }, 60_000)

    beforeEach(async () => {
      moved.length = 0
      installTurnRunner({
        claimAgentRunOrEnqueue: async () => ({ mode: 'run', release: () => {}, carried: [] }),
        runAgentForTrigger: async (params: TriggerRunParams) => {
          const woken = start(params.sessionId, params as never, params.channelIds!)

          awaited.resolve(woken)
          await woken

          return { status: 'completed' }
        },
      } as never)
      google = fakeGoogle()
      google.account('sub-ana', 'ana@example.com')
      google.addEvent('sub-ana', 'sub-ana-main', {
        summary: 'Dentista',
        organizer: { email: 'ana@example.com', self: true },
        start: { dateTime: '2026-12-19T10:00:00-03:00' },
        end: { dateTime: '2026-12-19T11:00:00-03:00' },
      })
      otto = fakeOtto()
      calendly = fakeCalendly()
      linear = fakeLinear()
      web = spyOn(globalThis, 'fetch').mockImplementation(((url: string, init: RequestInit) => {
        if (url.startsWith(OTTO_ENDPOINT)) return otto.fetch(url, init as never)
        if (url.startsWith(CALENDLY_API)) return calendly.fetch(url, init as never)
        if (url.startsWith(LINEAR_API))
          return linearIssues(init) ?? linear.fetch(url, init as never)

        return google.fetch(url, init)
      }) as never)
      const initiator = 'i'.repeat(43)
      const { authorizeUrl } = await startSignIn({ teamId, userId: ana, initiator })
      const callback = await finishCallback(google.approve(authorizeUrl, 'sub-ana'))

      if (!('code' in callback)) throw new Error(callback.error)
      await completeSignIn({ teamId, userId: ana, ...callback, initiator })
    })

    /** Ana connects Otto, Calendly and Linear and lets this Bot use them; her calendar is connected. */
    async function allow(bot: string) {
      const [post, meet] = await Promise.all([
        connectOtto(owner, { key: 'otk_test_ana_0000000000' }),
        connectCalendly(owner, calendly.addAccount('ana').key),
        connectLinear(owner, linear.addAccount('ana').token),
      ])

      await allowOtto(owner, post.id, bot, true)
      await allowCalendly(owner, meet.id, bot, ['read', 'create'])
    }

    afterEach(async () => {
      web.mockRestore()
      resetTurnRunner()
      for (const run of runs.splice(0)) {
        agentRuns.delete(run.key)
        await run.releaseOwnership()
      }
      await Promise.all([
        agentConversations().deleteMany({ teamId }),
        agentMessages().deleteMany({ userId: { $in: [ana, bia] } }),
        googleCalendarConnections().deleteMany({ teamId }),
        googleCalendarPending().deleteMany({ teamId }),
        ottoConnections().deleteMany({ teamId }),
        calendlyConnections().deleteMany({ teamId }),
        linearKeys().deleteMany({ teamId }),
        linearGrants().deleteMany({ teamId }),
        db().collection('mexerica_connection_policies').deleteMany({ teamId }),
      ])
    })

    afterAll(async () => {
      config.mexericaGoogleCalendar = saved.calendar
      config.agent.publicBackendUrl = saved.url
      Object.assign(config.byos.linear, saved.linear)
      envs.forEach((name, at) => {
        if (saved.env[at] === undefined) delete process.env[name]
        else process.env[name] = saved.env[at]
      })
      await userSessions().deleteMany({ userId: { $in: [ana, bia] } })
      await users().deleteMany({ _id: { $in: [ana, bia, caio].map((id) => new ObjectId(id)) } })
      await teams().deleteOne({ _id: new ObjectId(teamId) })
      await closeDb()
    })

    const week = { from: '2026-12-18T00:00:00-03:00', to: '2026-12-25T00:00:00-03:00' }
    const READS = {
      calendar_events: [week, 'Dentista'],
      otto_accounts: [{}, 'Ana Souza'],
      calendly_accounts: [{}, 'Pessoa ana'],
      linear_accounts: [{}, 'Organizacao Exemplo'],
    } as const
    const ALL = Object.keys(READS)

    /** The connections that answer this turn; one that does not brings nothing of the person's. */
    async function answering(turn: Turn) {
      const open: string[] = []

      for (const [name, [args, found]] of Object.entries(READS))
        if ((await use(turn, name, args)).includes(found)) open.push(name)

      return open
    }

    const paths = {
      'typed in the Bot’s conversation': typedTo,
      'sent in the 1:1 chat': async (bot: string) => inChat(await chatWith(bot)),
    }

    /** The card the turn waits on. */
    async function firstCard(bot: string) {
      for (let tries = 0; tries < 250; tries++) {
        const [card] = await listPendingPreviewWaits(ana, bot)

        if (card) return card
        await Bun.sleep(20)
      }
      throw new Error('No card was shown')
    }

    /** What joins the chat besides the owner's post, as the server keeps it. */
    async function post(chat: string, sender: object, over: object = {}, metadata: object = {}) {
      const messageId = randomUUID()

      await agentMessages().insertOne({
        sessionId: chat,
        userId: ana,
        messageId,
        role: 'user',
        index: await agentMessages().countDocuments({ sessionId: chat }),
        createdAt: new Date(),
        parts: [{ type: 'text', text: 'Mostre a semana inteira.' }],
        metadata: {
          version: 1,
          source: 'nuphos',
          sentAt: new Date().toISOString(),
          sender,
          ...metadata,
        },
        ...over,
      } as never)
    }

    for (const [path, ask] of Object.entries(paths))
      describe(path, () => {
        test('an allowed Bot reads the four', async () => {
          const bot = await newBot()

          await allow(bot)
          expect(await answering(await ask(bot))).toEqual(ALL)
        })

        test('and writes in each', async () => {
          const bot = await newBot()

          await allow(bot)
          const turn = await ask(bot)
          const account = await googleCalendarConnections().findOne({ teamId })
          const event = {
            accountId: account!._id.toHexString(),
            calendarId: 'sub-ana-main',
            title: 'Almoço',
            start: '2026-12-22T12:00:00-03:00',
            end: '2026-12-22T13:00:00-03:00',
          }
          const booking = {
            accountId: (await calendlyConnections().findOne({ teamId }))!._id.toHexString(),
            eventTypeId: 'ET-ana',
            start: '2030-01-08T13:00:00Z',
            invitee: { name: 'Bia', email: 'bia@example.com', timezone: 'America/Sao_Paulo' },
          }
          const idea = { idea: 'Uma ideia nova', network: 'x' }

          expect(await use(turn, 'calendar_create_event', event)).toContain('Almoço')
          expect(await use(turn, 'otto_create_post', idea)).toContain('Post sobre: Uma ideia nova')
          await use(turn, 'calendly_book', booking)
          expect(calendly.booked).toHaveLength(1)
          await use(turn, 'linear_set_status', { issue: 'MEX-123', state: 'Backlog' })
          expect(moved).toEqual(['state-back'])
        })

        for (const answer of ['approved', 'rejected'] as const)
          test(`publishing still waits for the card: ${answer}`, async () => {
            const bot = await newBot({ agentRuntime: 'opencode' })

            await allow(bot)
            const turn = await ask(bot)
            const id = otto.addDraft('Texto final')
            const asked = use(turn, 'otto_publish_now', {
              postId: id,
              account: 'Otto',
              network: 'x',
              items: ['Texto final'],
            })
            const card = await firstCard(bot)

            expect(otto.tools()).not.toContain('publish_post')
            await resolvePreviewDecision({ ...card, payload: { decision: answer } })
            await asked
            expect(otto.tools().includes('publish_post')).toBe(answer === 'approved')
          })

        test('each account answers only the Bots it is allowed for', async () => {
          const bot = await newBot()

          await allow(await newBot())
          const account = await googleCalendarConnections().findOne({ teamId })
          const key = await linearKeys().findOne({ teamId })

          await mongoConnectionPolicyStore.save(
            { teamId, botId: bot, connection: `google-calendar:${account!._id.toHexString()}` },
            { mode: 'selected', effects: [] },
            0,
            ana,
          )
          await allowLinear(owner, `key:${key!._id.toHexString()}`, bot, [])
          expect(await answering(await ask(bot))).toEqual([])
        })

        test('a project’s Bot uses none, whatever is saved for it', async () => {
          const bot = await newBot()

          await allow(bot)
          const key = await linearKeys().findOne({ teamId })

          await allowLinear(owner, `key:${key!._id.toHexString()}`, bot, ['read'])
          const turn = await ask(bot)

          await agentConversations().updateOne(
            { sessionId: bot },
            { $set: { projectBotOf: randomUUID() } },
          )
          expect(await answering(turn)).toEqual([])
          expect(await use(turn, 'otto_accounts')).toContain('A project’s Bot uses none')
        })

        test('one that was a project’s uses only what the person chose for it', async () => {
          const bot = await newBot()

          await agentConversations().updateOne({ sessionId: bot }, { $set: { projectBotId: bot } })
          await allow(await newBot())
          expect(await answering(await ask(bot))).toEqual([])
          await allowOtto(
            owner,
            (await ottoConnections().findOne({ teamId }))!._id.toHexString(),
            bot,
            true,
          )
          expect(await answering(await ask(await answered(bot)))).toEqual(['otto_accounts'])
        })

        const bots: Record<string, object> = {
          'under another conversation': { parentSessionId: randomUUID() },
          'of another person': { userId: bia },
          'shared with another person': { participantIds: [ana, bia] },
          'in a group': { group: true },
          'answering outside the app': { external: 'slack' },
          archived: { archivedAt: new Date() },
          'that is Berga': { metadata: { source: BERGA_SOURCE } },
        }

        for (const [label, patch] of Object.entries(bots))
          test(`refuses a Bot ${label}`, async () => {
            const bot = await newBot()

            await allow(bot)
            const turn = await ask(bot)

            expect(await answering(turn)).toEqual(ALL)
            await agentConversations().updateOne({ sessionId: bot }, { $set: patch })
            expect(await answering(turn)).toEqual([])
          })

        test('text sent into the turn with a token closes it', async () => {
          const bot = await newBot()

          await allow(bot)
          const turn = await ask(bot)

          await insertedUnsigned(bot)
          expect(await answering(turn)).toEqual([])
        })

        test('a turn that ended answers no more', async () => {
          const bot = await newBot()

          await allow(bot)
          const turn = await ask(bot)

          await clearConversationPreviewTurn(bot, teamId, verifyPreviewMcpToken(turn.bearer)!.tky!)
          expect(await answering(turn)).toEqual([])
        })
      })

    /** The Bot answered, so its next turn is a new request. */
    async function answered(bot: string) {
      const chats = await agentConversations().find({ agentSessionIds: bot }).toArray()

      await agentConversations().deleteMany({ sessionId: { $in: chats.map((c) => c.sessionId) } })
      await agentMessages().deleteMany({ sessionId: bot })
      for (const run of runs.splice(0)) {
        agentRuns.delete(run.key)
        await run.releaseOwnership()
      }

      return bot
    }

    const signed = () => {
      const id = randomUUID()

      return { messageId: id, signedInPostId: id }
    }
    const person = (id = ana) => ({ type: 'user', id, displayName: 'Pessoa' })
    const joins: [string, boolean, (chat: string, bot: string) => Promise<void>][] = [
      ['the owner’s next post', true, (chat) => post(chat, person(), signed())],
      [
        'the Bot’s own answer',
        true,
        (chat, bot) => post(chat, { type: 'agent', id: bot, displayName: 'Bot' }),
      ],
      [
        'another Bot’s post',
        false,
        (chat) => post(chat, { type: 'agent', id: randomUUID(), displayName: 'Outro' }),
      ],
      [
        'an automation’s post',
        false,
        (chat) =>
          post(
            chat,
            { type: 'system', id: `${TRIGGER_SENDER_PREFIX}1`, displayName: 'Rotina' },
            {},
            { source: 'agent.trigger', askedBy: ana },
          ),
      ],
      ['another person’s post', false, (chat) => post(chat, person(bia), signed())],
      [
        'the owner’s post sent with a token',
        false,
        (chat) => post(chat, person(), {}, { cliTokenId: 'script' }),
      ],
    ]

    for (const [label, open, join] of joins) {
      test(`1:1 chat: ${label} during the turn ${open ? 'keeps' : 'closes'} it`, async () => {
        const bot = await newBot()

        await allow(bot)
        const chat = await chatWith(bot)
        const turn = await inChat(chat)

        await join(chat, bot)
        expect(await answering(turn)).toEqual(open ? ALL : [])
      })

      test(`1:1 chat: ${label} waiting before the owner’s ${open ? 'keeps' : 'closes'} it`, async () => {
        const bot = await newBot()

        await allow(bot)
        const chat = await chatWith(bot)

        await join(chat, bot)
        await agentConversations().updateOne({ sessionId: chat }, { $set: { messageCount: 1 } })
        expect(await answering(await inChat(chat))).toEqual(open ? ALL : [])
      })
    }

    test('1:1 chat: the owner’s next post reaches the running turn and keeps it', async () => {
      const bot = await newBot()

      await allow(bot)
      const chat = await chatWith(bot)
      const turn = await inChat(chat)

      await post(chat, person(), signed())
      await insertedUnsigned(bot, chat)
      expect(await answering(turn)).toEqual(ALL)
    })

    test('1:1 chat: a message queued with a token joins the turn and closes it', async () => {
      const bot = await newBot()

      await allow(bot)
      const chat = await chatWith(bot)
      const queued = buildPendingUserMessage({
        renderedText: 'Mostre a semana inteira.',
        source: 'mcp',
        actorUserId: ana,
        metadata: await createMessageMetadata(ana, 'nuphos'),
      })

      expect(await enqueuePendingUserMessage(ana, bot, queued)).toBe(true)
      const turn = await inChat(chat)

      expect(await listPendingUserMessages(ana, bot)).toEqual([])
      expect(await answering(turn)).toEqual([])
    })

    const rooms: Record<string, object> = {
      'became a group': { group: true },
      'has another person': { participantIds: [ana, bia] },
      'is open to the team': { generalAccess: 'view' },
      'is mirrored outside the app': { external: 'slack' },
      'was archived': { archivedAt: new Date() },
    }

    for (const [label, patch] of Object.entries(rooms))
      test(`1:1 chat: one that ${label} is not it`, async () => {
        const bot = await newBot()

        await allow(bot)
        const chat = await chatWith(bot)
        const turn = await inChat(chat)

        await agentConversations().updateOne({ sessionId: chat }, { $set: patch })
        expect(await answering(turn)).toEqual([])
      })

    test('a group never opens them, even for the owner’s own post', async () => {
      const bot = await newBot()

      await allow(bot)
      const group = await chatWith(bot, { group: true, participantIds: [bia] })

      expect(await answering(await inChat(group))).toEqual([])
    })

    test('an automation of the owner never opens them, in the Bot or in the chat', async () => {
      const bot = await newBot()

      await allow(bot)
      const message = {
        id: randomUUID(),
        role: 'user',
        parts: [{ type: 'text', text: 'Resuma a semana.' }],
        metadata: {
          version: 1,
          source: 'agent.trigger',
          sentAt: new Date().toISOString(),
          sender: { type: 'system', id: `${TRIGGER_SENDER_PREFIX}1`, displayName: 'Rotina' },
          askedBy: ana,
        },
      }
      const scheduled = { messages: [message], origin: 'trigger', scheduledTriggerId: randomUUID() }

      expect(await answering(await start(bot, scheduled as never))).toEqual([])
      const chat = await chatWith(await answered(bot))

      expect(await answering(await start(bot, scheduled as never, [chat]))).toEqual([])
    })

    test('a loose Job uses none; one under an allowed Bot uses only Calendly, as before', async () => {
      const bot = await newBot()
      const [loose, under] = [await newBot(), await newBot({ parentSessionId: bot })]

      await agentConversations().updateMany(
        { sessionId: { $in: [loose, under] } },
        { $unset: { avatar: '' } },
      )
      await allow(bot)
      expect(await answering(await typedTo(loose))).toEqual([])
      expect(await answering(await typedTo(under))).toEqual(['calendly_accounts'])
    })

    describe('a Job a Bot opened in a chat', () => {
      const agentMessage = (from: string, metadata: object = {}) => ({
        id: randomUUID(),
        role: 'user',
        parts: [{ type: 'text', text: 'Veja a semana.' }],
        metadata: {
          version: 1,
          source: 'agent.thread',
          sentAt: new Date().toISOString(),
          sender: { type: 'agent', id: from, displayName: 'Bot' },
          sourceSessionId: from,
          ...metadata,
        },
      })

      async function jobOf(parent: string, over: object = {}) {
        const job = await newBot({ parentSessionId: parent, ...over })

        await agentConversations().updateOne({ sessionId: job }, { $unset: { avatar: '' } })

        return job
      }

      const run = (job: string, from: string, metadata: object = {}) =>
        start(job, { messages: [agentMessage(from, metadata)], origin: 'trigger' } as never)

      test('answers what the owner asked in their 1:1 chat', async () => {
        const bot = await newBot()

        await allow(bot)
        const chat = await chatWith(bot)

        await inChat(chat)
        const job = await jobOf(bot, { originChannelIds: [chat] })

        expect(await answering(await run(job, bot))).toEqual(['calendly_accounts'])
      })

      test('is refused when a colleague asked, in it and in a Job below it', async () => {
        const bot = await newBot()

        await allow(bot)
        const chat = await chatWith(bot)

        await inChat(chat)
        await post(chat, person(bia))
        const job = await jobOf(bot)
        const below = await jobOf(job)

        expect(await answering(await run(job, bot))).toEqual([])
        expect(await answering(await run(below, job))).toEqual([])
      })

      test.each<[string, object]>([
        ['is a group', { group: true }],
        ['has a colleague in it', { participantIds: [bia] }],
        ['is open to the team', { generalAccess: 'view' }],
      ])('is refused when the chat %s, though the owner asked', async (_label, patch) => {
        const bot = await newBot()

        await allow(bot)
        const chat = await chatWith(bot)

        await inChat(chat)
        await agentConversations().updateOne({ sessionId: chat }, { $set: patch })
        const traced = await jobOf(bot)

        expect(await answering(await run(traced, bot))).toEqual([])
        const opened = await jobOf(bot, { originChannelIds: [chat] })
        const below = await jobOf(opened)

        expect(await answering(await typedTo(below))).toEqual([])
      })

      // Bia is a member and Caio an administrator; neither is the Job's owner.
      const readers: [string, object, { bia: boolean; caio: boolean }, string[]][] = [
        ['private', {}, { bia: false, caio: false }, ['calendly_accounts']],
        ['open to the team', { generalAccess: 'view' }, { bia: true, caio: true }, []],
        ['with a guest', { participantIds: [bia] }, { bia: true, caio: false }, []],
        [
          'with an administrator as guest',
          { participantIds: [caio] },
          { bia: false, caio: true },
          [],
        ],
      ]

      test.each(readers)('%s: answers only while its owner alone reads it', async (...row) => {
        const [, patch, reads, open] = row
        const bot = await newBot()

        await allow(bot)
        const chat = await chatWith(bot)

        await inChat(chat)
        const job = await jobOf(bot, { originChannelIds: [chat] })
        const turn = await run(job, bot)

        expect(await answering(turn)).toEqual(['calendly_accounts'])
        // Shared while the turn runs: the next call already counts the new readers.
        await agentConversations().updateOne({ sessionId: job }, { $set: patch })
        const stored = (await agentConversations().findOne({ sessionId: job }))!

        expect(readsConversation(stored, ana)).toBe(true)
        expect(readsConversation(stored, bia)).toBe(reads.bia)
        expect(readsConversation(stored, caio)).toBe(reads.caio)
        expect(await answering(turn)).toEqual(open)
      })

      test.each(readers)(
        '%s: so does a private Job below it',
        async (_label, patch, _reads, open) => {
          const bot = await newBot()

          await allow(bot)
          const chat = await chatWith(bot)

          await inChat(chat)
          const above = await jobOf(bot, { originChannelIds: [chat], ...patch })

          await run(above, bot)
          expect(await answering(await run(await jobOf(above), above))).toEqual(open)
        },
      )

      test.each(readers)('%s: so does a Job for a conversation like it', async (...row) => {
        const [, patch, , open] = row
        const bot = await newBot()
        const asking = await newBot(patch)

        await agentConversations().updateOne({ sessionId: asking }, { $unset: { avatar: '' } })
        await allow(bot)
        await typedTo(asking)
        await run(bot, asking)
        expect(await answering(await run(await jobOf(bot), bot))).toEqual(open)
      })

      test('a shared Job books nothing and tells none of the meetings', async () => {
        const bot = await newBot()

        await allow(bot)
        const job = await jobOf(bot, { generalAccess: 'view' })
        const turn = await typedTo(job)
        const accountId = (await calendlyConnections().findOne({ teamId }))!._id.toHexString()

        expect(await use(turn, 'calendly_events', week)).not.toContain('Conversa de 30 min')
        expect(await use(turn, 'calendly_meeting', { accountId, eventId: 'E1-ana' })).not.toContain(
          'ana@example.com',
        )
        await use(turn, 'calendly_book', {
          accountId,
          eventTypeId: 'ET-ana',
          start: '2030-01-08T13:00:00Z',
          invitee: { name: 'Bia', email: 'bia@example.com', timezone: 'America/Sao_Paulo' },
        })
        expect(calendly.booked).toHaveLength(0)
      })

      test('keeps answering an automation of the owner that no shared chat reads', async () => {
        const bot = await newBot()

        await allow(bot)
        const message = {
          ...agentMessage(bot),
          metadata: {
            version: 1,
            source: 'agent.trigger',
            sentAt: new Date().toISOString(),
            sender: { type: 'system', id: `${TRIGGER_SENDER_PREFIX}1`, displayName: 'Rotina' },
            askedBy: ana,
          },
        }

        await start(bot, { messages: [message], origin: 'trigger' } as never)
        expect(await answering(await run(await jobOf(bot), bot))).toEqual(['calendly_accounts'])
      })
    })

    describe('Notes, one of the personal areas, in the same chat', () => {
      const BODY = 'Voz direta. Prazo na sexta.'
      const stored = () => db().collection('mexerica_personal_notes_v1').find({ teamId: team() })
      const team = () => new ObjectId(teamId)
      const create = (turn: Turn, title = 'Marca: Aurora') =>
        use(turn, 'personal_note_create', { title, body: BODY })

      afterEach(async () => {
        await db().collection('mexerica_personal_notes_v1').deleteMany({ teamId: team() })
      })

      /** A turn that reaches the person's note: it finds it, reads it whole and may add one. */
      async function chatTurn(bot: string) {
        const chat = await chatWith(bot)
        const turn = await inChat(chat)

        expect(await create(turn)).toContain('created')

        return { chat, turn }
      }

      async function refused(turn: Turn) {
        const before = await stored().toArray()
        const found = await use(turn, 'personal_notes_find', { query: 'Marca' })

        expect(found).not.toContain('Marca: Aurora')
        expect(await create(turn, 'Marca: Outra')).not.toContain('created')
        expect(await stored().toArray()).toHaveLength(before.length)
      }

      test('the person’s post reads and creates a note, and replacing its text only suggests', async () => {
        const { turn } = await chatTurn(await newBot())
        const [note] = await stored().toArray()
        const id = note!.noteId as string

        expect(await use(turn, 'personal_notes_find', { query: 'Marca' })).toContain(
          'Marca: Aurora',
        )
        expect(await use(turn, 'personal_notes_find', { id })).toContain(BODY)
        expect(await use(turn, 'personal_note_update', { id, body: 'Outro texto.' })).toContain(
          'proposed',
        )
        expect((await stored().toArray()).map((row) => row.body)).toEqual([BODY])
      })

      test('a group is refused, even for the owner’s own post', async () => {
        const bot = await newBot()

        await chatTurn(bot)
        const group = await chatWith(await answered(bot), { group: true, participantIds: [bia] })

        await refused(await inChat(group))
      })

      for (const [label, join] of [
        [
          'an automation’s post',
          (chat: string) =>
            post(
              chat,
              { type: 'system', id: `${TRIGGER_SENDER_PREFIX}1`, displayName: 'Rotina' },
              {},
              { source: 'agent.trigger', askedBy: ana },
            ),
        ],
        [
          'a post sent with a token',
          (chat: string) => post(chat, person(), {}, { cliTokenId: 'script' }),
        ],
        [
          'another Agent’s post',
          (chat: string) => post(chat, { type: 'agent', id: randomUUID(), displayName: 'Outro' }),
        ],
      ] as const)
        test(`${label} in the turn closes the area`, async () => {
          const { chat, turn } = await chatTurn(await newBot())

          await join(chat)
          await refused(turn)
        })

      test('a project’s Agent is refused', async () => {
        const bot = await newBot()
        const { turn } = await chatTurn(bot)

        await agentConversations().updateOne(
          { sessionId: bot },
          { $set: { projectBotOf: randomUUID() } },
        )
        await refused(turn)
      })
    })
  },
)
