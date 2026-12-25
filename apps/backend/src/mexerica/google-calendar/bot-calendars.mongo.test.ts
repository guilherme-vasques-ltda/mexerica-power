// Which of the person's calendars each Bot uses, with the token its run is started with, answering a
// message the person typed (MEP-2105). Google is simulated and the data fictitious, in an isolated
// database.
import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { createBot } from '@/lib/agent/bots'
import { setConversationPreviewContext } from '@/lib/agent/db'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { mintPreviewMcpToken, verifyPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { resolvePreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context-resolve'
import { closeDb, connectDb, db } from '@/lib/db'
import { teams } from '@/lib/identity/shared'
import { useAgentsIdentity } from '@/lib/test/doubles/agents-identity'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useTokenRevocation } from '@/lib/test/doubles/token-revocation'
import { agentSessions } from '@/routes/agent-sessions'

import { mongoConnectionPolicyStore } from '../connection-policy-store'
import { mongoHumanTurnStore } from '../device-apps/human-turn'
import { runtimeCallerScope } from '../device-apps/runtime-caller'
import { openProjectBot, releaseProjectBot } from '../projects/bot'
import { createProject } from '../projects/service'
import { mongoProjectStore, projects } from '../projects/store'

import { eventsFor } from './events'
import { addFeed } from './feeds/feeds'
import { calendarFeeds } from './feeds/store'
import { completeSignIn, finishCallback, startSignIn } from './flow'
import { fakeGoogle } from './google.fixture'
import { googleCalendarConnections, googleCalendarPending } from './store'
import { calendarToolModule } from './tools'

import type { ProjectDeps } from '../projects/service'

const ana = new ObjectId().toHexString()
const team = new ObjectId().toHexString()
const owner = { teamId: team, userId: ana, membership: 0 }
const week = { from: '2026-12-18T00:00:00-03:00', to: '2026-12-25T00:00:00-03:00' }
const saved = config.mexericaGoogleCalendar
const publicUrl = config.agent.publicBackendUrl
const LINKED = [
  'BEGIN:VCALENDAR',
  'BEGIN:VEVENT',
  'UID:f1',
  'DTSTART:20261220T130000Z',
  'DTEND:20261220T140000Z',
  'SUMMARY:Treino',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n')
const live: ProjectDeps = {
  store: mongoProjectStore,
  memberIds: async () => [ana],
  now: () => new Date(),
}
// The real maker of Bots, on a computer chosen here instead of one read from the runtime catalog.
const make: typeof createBot = (userId, teamId, bypass, bot, sessionId) =>
  createBot(userId, teamId, bypass, { ...bot, agentRuntime: 'claude-code' }, sessionId)

// Only the identity checks are stood in for: they call the account service, not this backend.
useTokenRevocation({ isTokenRevoked: async () => false, inheritRevocation: async () => false })
useAgentsIdentity({
  verifyAgentForActor: async (userId, conversationOwnerUserId, sessionId) => ({
    userId,
    sessionId,
    conversationOwnerUserId,
  }),
})
useIdentity({ getTeamMembership: async () => ({ role: 'EDITOR', team: { id: team } }) })

const route = new Hono()

route.use('/agent-sessions/*', runtimeCallerScope)
route.route('/agent-sessions', agentSessions)

/**
 * The calendar tools as the route runs them, but for the role it gives every Bot in its own chat:
 * with a role the direct chat is refused before the calendars' own rule is asked.
 */
const calendars = new Hono()

calendars.use('*', runtimeCallerScope)
calendars.post('/agent-sessions/:sessionId/teams/:teamId/mcp-tools', async (c) => {
  const claims = verifyPreviewMcpToken(c.req.header('Authorization')!.slice('Bearer '.length))!
  const { bergaRole: _role, ...ctx } = await resolvePreviewToolContext({
    userId: ana,
    ...c.req.param(),
    tokenTurnKey: claims.tky,
    tokenTurnOrigin: claims.tor,
  })
  const { params } = await c.req.json<{ params: { name: string; arguments: object } }>()

  return c.json(await calendarToolModule().handlers(ctx)[params.name]!({ ...params.arguments }))
})

async function storedBot(over: Record<string, unknown> = {}) {
  const sessionId = crypto.randomUUID()

  await agentConversations().insertOne({
    sessionId,
    userId: ana,
    teamId: team,
    title: 'Bot',
    firstMessage: '',
    messageCount: 1,
    avatar: '05-rembrandt',
    createdAt: new Date(),
    lastActiveAt: new Date(),
    generalAccess: 'none',
    agentRuntime: 'claude-code',
    ...over,
  } as never)

  return sessionId
}

async function newProjectBot() {
  const actor = { teamId: team, userId: ana, role: 'EDITOR' } as const
  const project = await createProject(live, actor, {
    name: 'Loja Aurora',
    repos: [],
    instructions: '',
    visibility: 'private',
    memberIds: [],
  })
  const { sessionId } = await openProjectBot(live, actor, project._id, 'pt-BR', { create: make })

  return { projectId: project._id, bot: sessionId }
}

/** The Bot calls one tool in the turn that answers a message the person has just typed to it. */
async function ask(
  bot: string,
  name: string,
  args: Record<string, unknown> = {},
  app: Hono = calendars,
) {
  const turnKey = crypto.randomUUID()
  const messageId = crypto.randomUUID()
  const nonce = crypto.randomUUID()
  const token = await mintPreviewMcpToken({
    userId: ana,
    sessionId: bot,
    teamId: team,
    apiOrigin: 'https://backend.test',
    humanTurn: true,
    turnKey,
    turnOrigin: 'user',
  })

  await setConversationPreviewContext(bot, team, {
    activeTurnKey: turnKey,
    activeTurnOrigin: 'user',
    activeTurnHuman: true,
  })
  await agentMessages().insertOne({
    sessionId: bot,
    userId: ana,
    messageId,
    index: await agentMessages().countDocuments({ sessionId: bot }),
    role: 'user',
    parts: [{ type: 'text', text: 'como está a minha semana?' }],
    metadata: { source: 'nuphos', sender: { type: 'user', id: ana } },
    createdAt: new Date(),
  } as never)
  await mongoHumanTurnStore().record(bot, ana, messageId, nonce)
  await mongoHumanTurnStore().bind(
    { sessionId: bot, userId: ana, messageId, nonce },
    turnKey,
    verifyPreviewMcpToken(token)!.jti!,
  )
  const response = await app.request(`/agent-sessions/${bot}/teams/${team}/mcp-tools`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  })

  expect(response.status).toBe(200)

  return JSON.stringify(await response.json())
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('the calendars each Bot uses (MEP-2105)', () => {
  let google: ReturnType<typeof fakeGoogle>
  let web: { mockRestore(): void }
  let account = ''
  let dentist = ''
  let feed = ''
  const agenda = () => google.accounts.get('sub-ana')!.events.get('sub-ana-main')!
  const place = () => ({ accountId: account, calendarId: 'sub-ana-main' })
  const lunch = () => ({
    ...place(),
    title: 'Almoço',
    start: '2026-12-22T12:00:00-03:00',
    end: '2026-12-22T13:00:00-03:00',
  })
  const choose = (botId: string, connection: string, effects: 'read'[] | null) =>
    mongoConnectionPolicyStore.save(
      { teamId: team, botId, connection },
      effects ? { mode: 'selected', effects } : { mode: 'all', effects: [] },
      0,
      ana,
    )

  /** Every tool answers with the rule, and neither Google nor the linked calendar was touched. */
  async function expectNone(bot: string, app?: Hono) {
    const before = JSON.stringify(agenda())

    google.calls.length = 0
    for (const [name, args] of [
      ['calendar_sources', {}],
      ['calendar_events', week],
      ['calendar_create_event', lunch()],
      ['calendar_update_event', { ...place(), eventId: dentist, title: 'Outro' }],
      ['calendar_delete_event', { ...place(), eventId: dentist }],
    ] as const) {
      const answer = await ask(bot, name, args, app)

      expect([name, answer.includes('Nothing was read or changed')]).toEqual([name, true])
      expect(answer).not.toMatch(/Dentista|Treino|Academia|ana@example/u)
    }
    expect(google.calls).toEqual([])
    expect(JSON.stringify(agenda())).toBe(before)
  }

  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated Mongo test database')
    await connectDb()
    config.mexericaGoogleCalendar = {
      ...saved,
      enabled: true,
      feedsEnabled: true,
      clientId: 'test-client.apps.example',
      clientSecret: 'test-secret',
      agentEnabled: false,
      encryptionKey: 'a'.repeat(64),
      encryptionKeyPrevious: undefined,
      encryptionKeyId: 'k1',
    }
    config.agent.publicBackendUrl = 'https://api.example.test'
    await teams().insertOne({
      _id: new ObjectId(team),
      name: 'Equipe de teste',
      avatarUrl: '',
      ownerID: new ObjectId(ana),
      contactEmails: [],
      members: [{ userId: new ObjectId(ana), role: 'EDITOR', joinedAt: new Date(0) }],
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)
  }, 60_000)

  beforeEach(async () => {
    google = fakeGoogle()
    google.account('sub-ana', 'ana@example.com')
    web = spyOn(globalThis, 'fetch').mockImplementation(((url: string, init: RequestInit) =>
      google.fetch(url, init)) as never)
    await googleCalendarConnections().deleteMany({ teamId: team })
    await calendarFeeds().deleteMany({ teamId: team })
    const initiator = 'i'.repeat(43)
    const { authorizeUrl } = await startSignIn({ teamId: team, userId: ana, initiator })
    const callback = await finishCallback(google.approve(authorizeUrl, 'sub-ana'))

    if (!('code' in callback)) throw new Error(callback.error)
    account = (await completeSignIn({ teamId: team, userId: ana, ...callback, initiator })).id
    dentist = google.addEvent('sub-ana', 'sub-ana-main', {
      summary: 'Dentista',
      organizer: { email: 'ana@example.com', self: true },
      start: { dateTime: '2026-12-19T10:00:00-03:00' },
      end: { dateTime: '2026-12-19T11:00:00-03:00' },
    }).id
    feed = (
      await addFeed(
        owner,
        { name: 'Academia', url: 'webcal://calendar.example.com/x/basic.ics' },
        {
          lookup: async () => [{ address: '93.184.215.14', family: 4 }],
          request: async () => new Response(LINKED),
        },
      )
    ).id
  })

  afterAll(async () => {
    web?.mockRestore()
    config.mexericaGoogleCalendar = saved
    config.agent.publicBackendUrl = publicUrl
    await projects().deleteMany({ teamId: team })
    await agentConversations().deleteMany({ teamId: team })
    await agentMessages().deleteMany({ userId: ana })
    await googleCalendarConnections().deleteMany({ teamId: team })
    await googleCalendarPending().deleteMany({ teamId: team })
    await calendarFeeds().deleteMany({ teamId: team })
    await db().collection('mexerica_connection_policies').deleteMany({ teamId: team })
    await db().collection('mexerica_device_app_human_turns').deleteMany({ userId: ana })
    await teams().deleteOne({ _id: new ObjectId(team) })
    await closeDb()
  })

  test('a project’s Bot made now uses none, and is told why', async () => {
    const { bot } = await newProjectBot()

    await expectNone(bot)
    await expectNone(bot, route)
    expect(await ask(bot, 'calendar_events', week)).toContain(
      'uses none of the person’s connections',
    )
  })

  test('nor does one made before, whatever is saved for it', async () => {
    const id = crypto.randomUUID()
    const bot = await storedBot({ projectBotOf: id, mexericaProjectId: id })

    await expectNone(bot)
    await choose(bot, `google-calendar:${account}`, null)
    await choose(bot, `calendar-feed:${feed}`, null)
    await expectNone(bot)
    await expectNone(bot, route)
  })

  test('once its project is gone, it uses only what the person chose for it', async () => {
    const { bot, projectId } = await newProjectBot()

    await releaseProjectBot(team, projectId, ana)
    await agentConversations().updateOne({ sessionId: bot }, { $unset: { archivedAt: '' } })
    const closed = await ask(bot, 'calendar_events', week)

    expect(closed).not.toMatch(/Dentista|Treino/u)
    expect(await ask(bot, 'calendar_sources')).not.toMatch(/ana@example|Academia/u)
    expect(await ask(bot, 'calendar_create_event', lunch())).toContain('connection_policy_denied')
    await choose(bot, `google-calendar:${account}`, ['read'])
    const open = await ask(bot, 'calendar_events', week)

    expect(open).toContain('Dentista')
    expect(open).not.toContain('Treino')
    expect(await ask(bot, 'calendar_create_event', lunch())).toContain('connection_policy_denied')
    expect(agenda().map((event) => event.summary)).toEqual(['Dentista'])
  })

  test('the person and their other Bots read and create as before', async () => {
    const bot = await storedBot()
    const read = await ask(bot, 'calendar_events', week)

    expect(read).toContain('Dentista')
    expect(read).toContain('Treino')
    expect(await ask(bot, 'calendar_sources')).toMatch(/ana@example.*Academia/u)
    expect(await ask(bot, 'calendar_create_event', lunch())).toContain('Almoço')
    expect(agenda().map((event) => event.summary)).toEqual(['Dentista', 'Almoço'])
    const mine = await eventsFor(owner, week, { kind: 'person' })

    expect(mine.events.map((event) => event.title)).toEqual(['Dentista', 'Treino', 'Almoço'])
  })
})
