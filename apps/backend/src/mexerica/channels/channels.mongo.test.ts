// Finding a channel, who sees a new one and an Agent's role, through the real routes and MongoDB.
// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
import { join } from 'node:path'

import { Glob } from 'bun'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { useAuthMiddleware } from '@/lib/test/doubles/auth-middleware'
import { useIdentity } from '@/lib/test/doubles/identity'
import { portableSchemas } from '@/lib/team-migration/format'
import { withPublicBotsOn } from '@/mexerica/public-bots-test-support'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { AuthVariables } from '@/middleware/auth'

withPublicBotsOn()

const TEAM = new ObjectId().toHexString()
const OTHER_TEAM = new ObjectId().toHexString()
const OWNER = 'owner-user'
const VIEWER = 'viewer-user'
const MEMBERS = [OWNER, VIEWER]
const SEEDED = { teamId: { $in: [TEAM, OTHER_TEAM] } }

// `send` says who is calling.
useAuthMiddleware({ requireAuth: async (_c, next) => next() })
useIdentity({
  getTeamMembership: async (userId, teamId) =>
    teamId === TEAM && MEMBERS.includes(userId) ? ({ role: 'MEMBER' } as never) : null,
  getTeamMembers: async () =>
    [
      { id: OWNER, name: 'Olive', email: 'olive@example.com', avatarURL: '' },
      { id: VIEWER, name: 'Vic', email: 'vic@example.com', avatarURL: '' },
    ] as never,
})

const { agent } = await import('@/routes/agent')
const { botRoleField } = await import('./role')
const { viewerActionFields } = await import('../conversation-detail')
const { serializeConversationList } = await import('@/routes/agent/conversations-list-view')
const { instructionsUpdate } = await import('@/lib/instructions/prompt')
const { projects } = await import('@/mexerica/projects/store')
const { channelInviteToolModule } =
  await import('@/lib/claude-code-preview/preview-tools/channel-invites')

type Caller = Partial<Pick<AuthVariables, 'userId' | 'sessionId' | 'agentRun' | 'cliToken'>>

const PERSON: Caller = { sessionId: 'signed-in' }
const AGENT_TOKEN = { cliToken: { kind: 'agent' } as AuthVariables['cliToken'] }
const CLI_TOKEN = { cliToken: { kind: 'user' } as unknown as AuthVariables['cliToken'] }

function send(method: string, path: string, body?: unknown, caller: Caller = {}) {
  const app = new Hono<{ Variables: AuthVariables }>()

  app.use('*', async (c, next) => {
    for (const [key, value] of Object.entries({ userId: OWNER, ...PERSON, ...caller }))
      c.set(key as keyof AuthVariables, value as never)
    c.set('user', { id: c.get('userId') } as never)
    await next()
  })
  app.route('/', agent)
  app.onError(errorHandler)

  return app.request(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}

async function seed(sessionId: string, extra: Partial<AgentConversation> = {}) {
  await agentConversations().insertOne({
    sessionId,
    userId: OWNER,
    teamId: TEAM,
    title: sessionId,
    firstMessage: '',
    messageCount: 0,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    ...extra,
  })
}

const channel = (sessionId: string, extra: Partial<AgentConversation> = {}) =>
  seed(sessionId, { kind: 'channel', group: true, generalAccess: 'view', ...extra })

const bot = (sessionId: string, extra: Partial<AgentConversation> = {}) =>
  seed(sessionId, { avatar: '07-ada', ...extra })

const find = (caller: Caller = {}, query = '') =>
  send('GET', `/channels/open?teamId=${TEAM}${query}`, undefined, { userId: VIEWER, ...caller })

const setRole = (sessionId: string, role: unknown, caller: Caller = {}) =>
  send('PATCH', `/conversations/${sessionId}/role`, { teamId: TEAM, role }, caller)

const stored = (sessionId: string) => agentConversations().findOne({ sessionId })

describe.skipIf(!process.env.TEST_MONGODB_URI)('channels and Agent roles', () => {
  beforeAll(async () => {
    await connectDb()
  })
  afterAll(async () => {
    await agentConversations().deleteMany(SEEDED)
    await projects().deleteMany(SEEDED)
    await closeDb()
  })
  beforeEach(async () => {
    await agentConversations().deleteMany(SEEDED)
    await projects().deleteMany(SEEDED)
  })

  describe('finding a channel', () => {
    type Page = {
      channels: {
        sessionId: string
        title: string
        people: number
        agents: number
        canReply: boolean
      }[]
      nextCursor: string | null
    }
    const page = async (query = '') => (await (await find({}, query)).json()) as Page
    const ids = async (query = '') => (await page(query)).channels.map((found) => found.sessionId)

    const project = (
      _id: string,
      visibility: 'team' | 'private' | 'members',
      memberIds: string[],
    ) =>
      projects().insertOne({
        _id,
        teamId: TEAM,
        createdBy: OWNER,
        visibility,
        memberIds,
        folder: _id,
      } as never)

    test('lists only what was shown to the team and the viewer is not in', async () => {
      await project('team-project', 'team', [])
      await project('my-project', 'members', [VIEWER])
      await project('closed-project', 'private', [])
      await bot('agent-a')
      await bot('agent-b')
      await channel('older', { lastActiveAt: new Date('2026-01-01') })
      await channel('newer', {
        generalAccess: 'reply',
        participantIds: ['third-user'],
        agentSessionIds: ['agent-a', 'agent-b', 'deleted-agent'],
      })
      await channel('in-team-project', {
        mexericaProjectId: 'team-project',
        lastActiveAt: new Date('2025-02-01'),
      })
      await channel('in-my-project', {
        mexericaProjectId: 'my-project',
        lastActiveAt: new Date('2025-01-01'),
      })
      await channel('in-closed-project', { mexericaProjectId: 'closed-project' })
      await channel('in-deleted-project', { mexericaProjectId: 'gone' })
      await channel('closed', { generalAccess: 'none' })
      await channel('legacy')
      await agentConversations().updateOne(
        { sessionId: 'legacy' },
        { $unset: { generalAccess: '' } },
      )
      await channel('archived', { archivedAt: new Date() })
      await channel('archived-for-me', { memberArchivedAt: { [VIEWER]: new Date() } })
      await channel('external', { external: 'slack' })
      await channel('private-room', { externalBotPrivateRoom: true })
      await channel('direct-link', { externalBotDirectLink: 'link' })
      await channel('topic', { botTopicOf: 'agent-a' })
      await channel('one-to-one', { agentSessionIds: ['agent-a'] })
      await agentConversations().updateOne({ sessionId: 'one-to-one' }, { $unset: { group: '' } })
      await channel('joined', { participantIds: [VIEWER] })
      await channel('mine', { userId: VIEWER })
      await channel('elsewhere', { teamId: OTHER_TEAM })
      await seed('a-task', { generalAccess: 'view' })

      const response = await find()

      expect(response.status).toBe(200)
      const found = (await response.json()) as Page

      expect(found.channels.slice(0, 2)).toEqual([
        { sessionId: 'newer', title: 'newer', people: 2, agents: 2, canReply: true },
        { sessionId: 'older', title: 'older', people: 1, agents: 0, canReply: false },
      ])
      expect(found.channels.map((entry) => entry.sessionId)).toEqual([
        'newer',
        'older',
        'in-team-project',
        'in-my-project',
      ])
      expect(found.nextCursor).toBeNull()
      // Nor does searching its exact name bring a hidden one out.
      for (const name of [
        'closed',
        'legacy',
        'archived',
        'external',
        'one-to-one',
        'in-closed-project',
      ])
        expect(await ids(`&search=${name}`)).not.toContain(name)
    })

    test('a channel closed again is gone on the next read', async () => {
      await channel('open')
      expect(await ids()).toEqual(['open'])
      await agentConversations().updateOne(
        { sessionId: 'open' },
        { $set: { generalAccess: 'none' } },
      )
      expect(await ids()).toEqual([])
    })

    test('searches by name alone, as text rather than a pattern', async () => {
      await channel('a', { title: 'Bills (2026)' })
      await channel('b', { title: 'Sales' })
      await channel('unnamed', { title: '' })

      expect(await ids('&search=bills%20(')).toEqual(['a'])
      expect(await ids('&search=.*')).toEqual([])
      // Who is in an unnamed channel is not a name to find it by.
      expect(await ids('&search=Olive')).toEqual([])
      expect((await find({}, `&search=${'x'.repeat(201)}`)).status).toBe(400)
      expect((await page()).channels.find((found) => found.sessionId === 'unnamed')?.title).toBe(
        'Olive',
      )
    })

    test('comes 50 at a time, and channels active at the same instant are not skipped', async () => {
      const lastActiveAt = new Date()

      for (let index = 0; index < 51; index++)
        await channel(`room-${String(index)}`, { lastActiveAt })
      const first = await page()

      expect(first.channels).toHaveLength(50)
      const second = await page(`&cursor=${encodeURIComponent(first.nextCursor!)}`)

      expect(second.nextCursor).toBeNull()
      expect(
        new Set([...first.channels, ...second.channels].map((found) => found.sessionId)).size,
      ).toBe(51)
      expect((await find({}, '&cursor=nonsense')).status).toBe(400)
    })

    test('is for a signed-in person of the team', async () => {
      await channel('open')
      for (const caller of [
        { userId: 'outsider' },
        AGENT_TOKEN,
        CLI_TOKEN,
        { agentRun: true as const },
      ])
        expect((await find(caller)).status).toBe(403)
    })
  })

  describe('who sees a new channel', () => {
    const create = async (body: object, caller: Caller = {}) => {
      const response = await send('POST', '/channels', { teamId: TEAM, ...body }, caller)
      const { sessionId } = (await response.json()) as { sessionId?: string }

      return { status: response.status, channel: sessionId ? await stored(sessionId) : null }
    }

    test('the request current phone apps make still creates a private channel', async () => {
      const made = await create({ title: 'Room', group: true })

      expect(made.status).toBe(201)
      expect(made.channel).toMatchObject({ generalAccess: 'none', group: true })
    })

    test('is stored as asked', async () => {
      for (const generalAccess of ['none', 'view', 'reply'])
        expect((await create({ generalAccess })).channel?.generalAccess).toBe(
          generalAccess as never,
        )
    })

    test('refuses another value, and a key opening it, without creating one', async () => {
      for (const generalAccess of ['all', null, 1])
        expect((await create({ generalAccess })).status).toBe(400)
      for (const generalAccess of ['view', 'reply'])
        for (const key of [AGENT_TOKEN, CLI_TOKEN, { agentRun: true as const }])
          expect((await create({ generalAccess }, key)).status).toBe(403)
      expect(await agentConversations().countDocuments(SEEDED)).toBe(0)
      expect((await create({ generalAccess: 'none' }, AGENT_TOKEN)).status).toBe(201)
    })
  })

  describe("an Agent's role", () => {
    test('its owner sets, trims and clears it', async () => {
      await bot('agent-a')
      const set = await setRole('agent-a', '  Bills and deadlines  ')

      expect(await set.json()).toEqual({ role: 'Bills and deadlines' })
      expect((await stored('agent-a'))?.mexericaBotRole).toBe('Bills and deadlines')
      expect((await setRole('agent-a', '🍊'.repeat(60))).status).toBe(200)
      expect((await setRole('agent-a', '   ')).status).toBe(200)
      expect((await stored('agent-a'))?.mexericaBotRole).toBeUndefined()
    })

    test('is refused for anyone else, anything else and any other shape', async () => {
      await bot('agent-a')
      await seed('job', { parentSessionId: 'agent-a' })
      await channel('room', { avatar: '07-ada' })

      expect((await setRole('agent-a', 'x', { userId: VIEWER })).status).toBe(404)
      expect((await setRole('job', 'x')).status).toBe(404)
      expect((await setRole('room', 'x')).status).toBe(404)
      for (const key of [AGENT_TOKEN, CLI_TOKEN, { agentRun: true as const }])
        expect((await setRole('agent-a', 'x', key)).status).toBe(403)
      const marks = [0x202a, 0x202e, 0x2066, 0x2069, 0x200e, 0x200f, 0x061c, 0x2028, 0x07, 0x0a]
      const refused = marks.map((mark) => `a${String.fromCodePoint(mark)}b`)

      for (const role of [...refused, 'x'.repeat(61), '🍊'.repeat(61), 7, undefined])
        expect((await setRole('agent-a', role)).status).toBe(400)
      expect((await stored('agent-a'))?.mexericaBotRole).toBeUndefined()
    })

    test('shows in the channel and the directory, except for an inactive guest', async () => {
      await bot('agent-a', { mexericaBotRole: 'Bills' })
      await bot('guest', { userId: VIEWER, mexericaBotRole: 'Secret', public: false })
      await bot('plain')
      await channel('room', {
        agentSessionIds: ['agent-a', 'guest', 'plain'],
        guestAgentIds: ['guest'],
      })
      const agents = await send('GET', `/conversations/room/agents?teamId=${TEAM}`)
      const listed = ((await agents.json()) as { agents: { sessionId: string; role?: string }[] })
        .agents

      expect(listed.map((agent) => [agent.sessionId, agent.role])).toEqual([
        ['agent-a', 'Bills'],
        ['guest', undefined],
        ['plain', undefined],
      ])
      const directory = await send('GET', `/team-directory?teamId=${TEAM}`)
      const { members } = (await directory.json()) as {
        members: { bots: { sessionId: string; role?: string }[] }[]
      }
      const bots = members.flatMap((member) => member.bots)

      expect(bots.find((found) => found.sessionId === 'agent-a')?.role).toBe('Bills')
      expect(bots.find((found) => found.sessionId === 'plain')).not.toHaveProperty('role')
      expect(bots.some((found) => found.sessionId === 'guest')).toBe(false)
      expect(await stored('room')).not.toHaveProperty('mexericaBotRole')
    })

    test("is on a signed-in app's list rows, for the viewer's own Bot alone", async () => {
      await bot('agent-a', { mexericaBotRole: 'Bills' })
      await bot('plain')
      await bot('theirs', { userId: VIEWER, mexericaBotRole: 'Sales', generalAccess: 'view' })
      const rows = async (query: string, caller: Caller = {}) => {
        const response = await send(
          'GET',
          `/conversations?teamId=${TEAM}${query}`,
          undefined,
          caller,
        )

        expect(response.status).toBe(200)

        return (
          (await response.json()) as { conversations: { sessionId: string; role?: string }[] }
        ).conversations
      }

      for (const query of ['', '&bots=true']) {
        const own = await rows(query)

        expect(own.find((row) => row.sessionId === 'agent-a')?.role).toBe('Bills')
        expect(own.find((row) => row.sessionId === 'plain')).not.toHaveProperty('role')
        for (const key of [AGENT_TOKEN, CLI_TOKEN, { agentRun: true as const }])
          for (const row of await rows(query, key)) expect(row).not.toHaveProperty('role')
      }
      // No list reaches another person's Bot today; the row itself still keeps its role back.
      const [theirs] = await serializeConversationList(
        [(await stored('theirs'))!],
        { id: OWNER } as never,
        TEAM,
        false,
        false,
        true,
      )

      expect(theirs).toMatchObject({ sessionId: 'theirs' })
      expect(theirs).not.toHaveProperty('role')
    })

    test('is in no answer to a key, nor in the directory an Agent reads', async () => {
      await bot('agent-a', { mexericaBotRole: 'Bills' })
      await channel('room', { agentSessionIds: ['agent-a'] })

      for (const path of [
        '/conversations',
        '/conversations/agent-a',
        '/conversations/room/agents',
        '/team-directory',
      ]) {
        for (const key of [AGENT_TOKEN, CLI_TOKEN, { agentRun: true as const }]) {
          const response = await send('GET', `${path}?teamId=${TEAM}`, undefined, key)

          expect(response.status).toBe(200)
          const answer = await response.text()

          expect(answer).toContain('agent-a')
          expect(answer).not.toContain('Bills')
        }
      }
      const own = await send('GET', `/conversations/agent-a?teamId=${TEAM}`)
      const detail = (await own.json()) as object

      expect(detail).toHaveProperty('role', 'Bills')
      expect(detail).not.toHaveProperty('mexericaBotRole')
      const { team_directory } = channelInviteToolModule().handlers({
        teamId: TEAM,
        userId: OWNER,
        sessionId: 'agent-a',
      } as never)
      const answer = JSON.stringify(await team_directory!({ label: 'Looking up the team' }))

      expect(answer).toContain('agent-a')
      expect(answer).not.toContain('Bills')
    })

    test('is absent from what the Agent is told', async () => {
      await bot('agent-a', { mexericaBotRole: 'Bills', instructions: 'Ship on Fridays.' })
      const { text } = await instructionsUpdate(TEAM, OWNER, 'agent-a', false)

      expect(text).toContain('Ship on Fridays.')
      expect(text).not.toContain('Bills')
    })

    test('has no other reader of the field', async () => {
      const source = join(import.meta.dir, '../..')
      const readers: string[] = []
      const field = /\bmexericaBotRole\b/

      for await (const file of new Glob('**/*.ts').scan(source))
        if (!file.endsWith('.test.ts') && field.test(await Bun.file(join(source, file)).text()))
          readers.push(file)

      // A new reader of the field must not be a prompt, a tool or a notice.
      expect(readers.toSorted((a, b) => a.localeCompare(b))).toEqual([
        'lib/agent/db/shared.ts',
        'lib/team-migration/format.ts',
        'mexerica/channels/role.ts',
        'routes/agent/conversation-doc.ts',
      ])
    })

    test("is always a string on the owner's detail of a Bot, and absent elsewhere", async () => {
      await bot('agent-a')
      await seed('task')
      const read = async (sessionId: string) => (await stored(sessionId))!

      expect(botRoleField(await read('agent-a'), OWNER)).toEqual({ role: '' })
      expect(botRoleField(await read('agent-a'), VIEWER)).toEqual({})
      expect(botRoleField(await read('task'), OWNER)).toEqual({})
      // The route's own helper leaves it out for a request made with a key.
      expect(await viewerActionFields(await read('agent-a'), OWNER, true)).toHaveProperty(
        'role',
        '',
      )
      expect(await viewerActionFields(await read('agent-a'), OWNER, false)).not.toHaveProperty(
        'role',
      )
    })

    test('travels with a team migration, checked as if it were typed', () => {
      const read = (mexericaBotRole: string) =>
        portableSchemas.session.safeParse({
          sessionId: 'agent-a',
          userId: OWNER,
          title: 'Agent',
          firstMessage: '',
          createdAt: new Date(),
          lastActiveAt: new Date(),
          mexericaBotRole,
        })

      expect(read('Bills').data?.mexericaBotRole).toBe('Bills')
      expect(read('x'.repeat(61)).success).toBe(false)
      expect(read(`a${String.fromCodePoint(0x202e)}b`).success).toBe(false)
    })
  })
})
