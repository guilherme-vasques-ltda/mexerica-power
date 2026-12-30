import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { mintCliToken } from '@/lib/identity/cli-tokens'
import { createUserSession } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { signNuphosToken } from '@/lib/identity/token'
import { requireAuth, requireTeamMember } from '@/middleware/auth/core'

import { fakeProvider } from './provider.fixture'
import { OFFICIAL_MCP_PROVIDERS } from './providers'
import { createOfficialMcpRoutes } from './routes'
import { officialMcpClients, officialMcpConnections, officialMcpPending } from './store'

const helium = OFFICIAL_MCP_PROVIDERS.helium10
const teamId = new ObjectId().toHexString()
const userId = new ObjectId().toHexString()
const botId = `bot-${new ObjectId().toHexString()}`
const initiator = 'i'.repeat(43)
const settings = config.mexericaOfficialMcp
const publicUrl = config.agent.publicBackendUrl

type Call = (method: string, path: string, body?: unknown) => Promise<Response>

describe.skipIf(!process.env.TEST_MONGODB_URI)('who changes an official connector account', () => {
  let fake: ReturnType<typeof fakeProvider>
  let app: Hono

  const as =
    (token: string): Call =>
    async (method, path, body) =>
      app.request(`/teams/${teamId}/official-mcp${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
  const cliToken = async (kind: 'personal' | 'agent') =>
    (await mintCliToken({ userId, name: kind, kind, teamId })).token
  const tokens = {
    'an agent run': async () => signNuphosToken(userId, 600),
    'an agent token': () => cliToken('agent'),
    'a CLI token': () => cliToken('personal'),
  }

  /** The provider's page approved, and its return taken by our callback. */
  async function approve(authorizeUrl: string) {
    const back = new URLSearchParams(fake.approve(authorizeUrl) as Record<string, string>)
    const page = await app.request(`/official-mcp/callback/helium10?${back.toString()}`)
    const link = /location\.href = "([^"]+)"/u.exec(await page.text())?.[1] ?? ''
    const query = new URL(link).searchParams

    return { state: query.get('state'), code: query.get('code'), initiator }
  }

  async function connect(call: Call, start: object = {}) {
    const started = await call('POST', '/helium10/start', {
      initiator,
      acceptBroad: true,
      ...start,
    })
    const { authorizeUrl } = (await started.json()) as { authorizeUrl: string }

    return approve(authorizeUrl)
  }

  beforeAll(async () => {
    await connectDb()
    const now = new Date()

    await users().insertOne({
      _id: new ObjectId(userId),
      email: `${userId}@example.test`,
      name: 'Ana',
      username: userId,
      avatarURL: '',
      language: 'en-US',
      createdAt: now,
      updatedAt: now,
    } as never)
    await teams().insertOne({
      _id: new ObjectId(teamId),
      name: 'Team',
      avatarUrl: '',
      ownerID: new ObjectId(),
      contactEmails: [],
      members: [{ userId: new ObjectId(userId), role: 'MEMBER', joinedAt: new Date(0) }],
      createdAt: now,
      updatedAt: now,
    } as never)
    await agentConversations().insertOne({
      sessionId: botId,
      userId,
      teamId,
      kind: 'bot',
      avatar: 'bot',
      createdAt: now,
      updatedAt: now,
    } as never)
  })

  beforeEach(async () => {
    config.mexericaOfficialMcp = {
      ...settings,
      enabled: true,
      providers: ['helium10'],
      encryptionKey: '11'.repeat(32),
      encryptionKeyId: 'test',
    }
    config.agent.publicBackendUrl = 'https://api.example.test'
    fake = fakeProvider(helium)
    const routes = createOfficialMcpRoutes({
      fetch: ((url: string, init: never) => fake.fetch(url, init)) as never,
    })

    app = new Hono()
    app.onError(errorHandler as never)
    app.use('/teams/:teamId/*', requireAuth as never, requireTeamMember() as never)
    app.route('/teams/:teamId/official-mcp', routes.team as never)
    app.route('/official-mcp', routes.callback)
    await Promise.all([
      officialMcpConnections().deleteMany({ teamId }),
      officialMcpPending().deleteMany({ teamId }),
      officialMcpClients().deleteMany({ provider: 'helium10' }),
    ])
  })

  afterAll(async () => {
    config.mexericaOfficialMcp = settings
    config.agent.publicBackendUrl = publicUrl
    await Promise.all([
      users().deleteOne({ _id: new ObjectId(userId) }),
      teams().deleteOne({ _id: new ObjectId(teamId) }),
      agentConversations().deleteOne({ sessionId: botId }),
      officialMcpConnections().deleteMany({ teamId }),
      officialMcpPending().deleteMany({ teamId }),
    ])
    await closeDb()
  })

  test('the person, signed in to the app, connects, chooses a Bot, renames and disconnects', async () => {
    const person = as(await createUserSession(userId))
    const done = await person('POST', '/helium10/complete', await connect(person))

    expect(done.status).toBe(200)
    const { id } = (await done.json()) as { id: string }
    const account = `/helium10/connections/${id}`

    const listed = await person('GET', '')

    expect(listed.status).toBe(200)
    expect(await listed.json()).toMatchObject({
      version: 1,
      providers: expect.arrayContaining([
        expect.objectContaining({ id: 'helium10', connections: [expect.objectContaining({ id })] }),
      ]),
    })
    expect((await person('PUT', `${account}/bots/${botId}`)).status).toBe(200)
    expect((await person('DELETE', `${account}/bots/${botId}`)).status).toBe(200)
    expect((await person('PUT', '/helium10/bots', { botIds: [botId] })).status).toBe(200)
    expect((await person('PATCH', account, { name: 'Shop' })).status).toBe(200)
    expect((await person('DELETE', account)).status).toBe(200)
  })

  test('saves exactly the reviewed list and rejects a stale screen after revocation', async () => {
    const person = as(await createUserSession(userId))
    const connected = await person('POST', '/helium10/complete', await connect(person))
    const { id, updatedAt } = (await connected.json()) as { id: string; updatedAt: string }
    const path = `/helium10/connections/${id}/bots`
    const snapshot = { reviewedAt: updatedAt, before: [], after: [botId, botId] }

    const granted = await person('PUT', path, snapshot)

    expect(granted.status).toBe(200)
    expect(await granted.json()).toMatchObject({ botIds: [botId] })
    expect((await person('DELETE', `${path}/${botId}`)).status).toBe(200)
    const stale = await person('PUT', path, snapshot)

    expect(stale.status).toBe(409)
    expect(await officialMcpConnections().findOne({ _id: new ObjectId(id) })).toMatchObject({
      botIds: [],
    })
  })

  test('a connection cannot atomically grant a Bot that belongs to someone else', async () => {
    const person = as(await createUserSession(userId))
    const connected = await person('POST', '/helium10/complete', await connect(person))
    const { id, updatedAt } = (await connected.json()) as { id: string; updatedAt: string }
    const result = await person('PUT', `/helium10/connections/${id}/bots`, {
      reviewedAt: updatedAt,
      before: [],
      after: [botId, 'not-a-bot-of-mine'],
    })

    expect(result.status).toBe(400)
    expect(await officialMcpConnections().findOne({ _id: new ObjectId(id) })).toMatchObject({
      botIds: [],
    })
  })

  test('a legacy connection can be reviewed during the only team membership', async () => {
    const person = as(await createUserSession(userId))
    const connected = await person('POST', '/helium10/complete', await connect(person))
    const { id, updatedAt } = (await connected.json()) as { id: string; updatedAt: string }

    await officialMcpConnections().updateOne(
      { _id: new ObjectId(id) },
      { $unset: { membership: '' } },
    )
    const reviewed = await person('PUT', `/helium10/connections/${id}/bots`, {
      reviewedAt: updatedAt,
      before: [],
      after: [botId],
    })

    expect(reviewed.status).toBe(200)
    expect(await reviewed.json()).toMatchObject({ botIds: [botId] })
  })

  for (const [who, token] of Object.entries(tokens)) {
    test(`${who} neither sees nor changes an account the person connected`, async () => {
      const person = as(await createUserSession(userId))
      const done = await person('POST', '/helium10/complete', await connect(person))
      const { id } = (await done.json()) as { id: string }
      const before = await officialMcpConnections().find({ teamId }).toArray()
      const account = `/helium10/connections/${id}`
      const call = as(await token())

      for (const [method, path, body] of [
        ['GET', ''],
        ['POST', '/helium10/start', { initiator, acceptBroad: true, add: true }],
        [
          'PUT',
          `${account}/bots`,
          { reviewedAt: new Date(0).toISOString(), before: [], after: [botId] },
        ],
        ['PUT', `${account}/bots/${botId}`],
        ['DELETE', `${account}/bots/${botId}`],
        ['PUT', '/helium10/bots', { botIds: [botId] }],
        ['PATCH', account, { name: 'Mine' }],
        ['DELETE', account],
        ['DELETE', '/helium10'],
      ] as const) {
        const refused = await call(method, path, body)

        expect([method, path, refused.status]).toEqual([method, path, 403])
      }
      expect(await officialMcpConnections().find({ teamId }).toArray()).toEqual(before)
      expect(await officialMcpPending().countDocuments({ teamId })).toBe(0)
    })

    test(`${who} neither opens a sign-in on a port of the computer nor finishes one`, async () => {
      Object.assign(helium, { loopback: true })
      try {
        const call = as(await token())
        const refused = await call('POST', '/helium10/start', {
          initiator,
          acceptBroad: true,
          loopbackPort: 50123,
        })

        expect(refused.status).toBe(403)
        expect(await officialMcpPending().countDocuments({ teamId })).toBe(0)
        const person = as(await createUserSession(userId))
        const returned = await connect(person, { loopbackPort: 50123 })

        expect((await call('POST', '/helium10/complete', returned)).status).toBe(403)
        expect(await officialMcpConnections().countDocuments({ teamId })).toBe(0)
        expect((await person('POST', '/helium10/complete', returned)).status).toBe(200)
      } finally {
        Reflect.deleteProperty(helium, 'loopback')
      }
    })
  }
})
