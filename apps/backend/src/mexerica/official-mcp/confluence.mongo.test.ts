import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'

import { confluenceGate } from './confluence'
import { setAccountBot } from './connections'
import { completeSignIn, finishCallback, startSignIn } from './flow'
import { fakeProvider } from './provider.fixture'
import { OFFICIAL_MCP_PROVIDERS } from './providers'
import { createOfficialMcpProxyHandler } from './proxy'
import { officialMcpClients, officialMcpConnections, officialMcpPending } from './store'

import type { OAuthFetch } from './oauth'
import type { CardOutcome } from '../computer-access/access-card'

const provider = OFFICIAL_MCP_PROVIDERS.confluence
const teamId = new ObjectId().toHexString()
const userId = new ObjectId().toHexString()
const otherId = new ObjectId().toHexString()
const bot = new ObjectId().toHexString()
const group = new ObjectId().toHexString()
const initiator = 'i'.repeat(43)
const settings = config.mexericaOfficialMcp
const publicUrl = config.agent.publicBackendUrl
const person = { teamId, userId, provider: provider.id }

let fake: ReturnType<typeof fakeProvider>
let answer: CardOutcome
let asked: string[]

/** Atlassian's server at the address that lists every tool. */
const atlassian = ((url: string, init: Parameters<OAuthFetch>[1]) =>
  fake.fetch(url === provider.endpoint ? provider.resource : url, init)) as OAuthFetch

/** Connects an account, with all or part of what is asked for, and lets the Bot use it. */
async function connect(scope: string | null = null) {
  fake.state.grantScope = scope
  const started = await startSignIn({ ...person, initiator }, { fetch: fake.fetch })
  const back = await finishCallback(provider.id, fake.approve(started.authorizeUrl), {
    fetch: fake.fetch,
  })

  if (!('code' in back)) throw new Error(back.error)
  const account = await completeSignIn(
    { ...person, state: back.state, code: back.code, initiator },
    { fetch: fake.fetch },
  )

  await setAccountBot({ ...person, connection: account.id, botId: bot, allowed: true })

  return account.id
}

async function use(connection: string, name: string, user = userId) {
  const app = new Hono<{ Variables: { agent: never; teamId: string } }>()

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('agent', { userId: user, sessionId: bot } as never)
    c.set('teamId', teamId)
    await next()
  })
  app.post(
    '/official-mcp/:provider/:connection',
    createOfficialMcpProxyHandler({
      fetch: fake.fetch,
      upstream: atlassian as never,
      membership: (async () => ({ role: 'MEMBER' })) as never,
      confluenceGate: (who, body, scopes) =>
        confluenceGate(who, body, scopes, async (_, line) => {
          asked.push(line)

          return answer
        }),
    }) as never,
  )
  const response = await app.request(`/official-mcp/confluence/${connection}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: { contentId: '123' } },
    }),
  })

  return { status: response.status, text: await response.text() }
}

const sent = () =>
  fake.state.mcpBodies.map((body) => (JSON.parse(body) as { params: { name: string } }).params.name)

describe.skipIf(!process.env.TEST_MONGODB_URI)('Confluence on MongoDB', () => {
  beforeAll(async () => {
    if (
      config.mongoUri !== process.env.TEST_MONGODB_URI ||
      !/^nuphos_test(?:_|$)/u.test(config.mongoDb)
    )
      throw new Error('Use an isolated nuphos_test database')
    await connectDb()
  })

  const clear = () =>
    Promise.all([
      officialMcpConnections().deleteMany({}),
      officialMcpPending().deleteMany({}),
      officialMcpClients().deleteMany({}),
      agentConversations().deleteMany({ teamId }),
      teams().deleteMany({ _id: new ObjectId(teamId) }),
    ])

  afterAll(async () => {
    config.mexericaOfficialMcp = settings
    config.agent.publicBackendUrl = publicUrl
    await clear()
    await closeDb()
  })

  beforeEach(async () => {
    await clear()
    await teams().insertOne({
      _id: new ObjectId(teamId),
      name: 'Team',
      avatarUrl: '',
      ownerID: new ObjectId(userId),
      contactEmails: [],
      members: [userId, otherId].map((id) => ({
        userId: new ObjectId(id),
        role: 'MEMBER',
        joinedAt: new Date(0),
      })),
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)
    await agentConversations().insertMany([
      { sessionId: bot, userId, teamId, avatar: 'bot', createdAt: new Date() },
      {
        sessionId: group,
        userId,
        teamId,
        kind: 'channel',
        agentSessionIds: [bot],
        participantUserIds: [otherId],
        createdAt: new Date(),
      },
    ] as never)
    config.mexericaOfficialMcp = {
      ...settings,
      enabled: true,
      providers: ['confluence'],
      encryptionKey: '11'.repeat(32),
      encryptionKeyId: 'test',
    }
    config.agent.publicBackendUrl = 'https://api.example.test'
    fake = fakeProvider(provider)
    answer = 'approved'
    asked = []
  })

  test('a Bot that is in a group reads, searches and writes for its owner', async () => {
    const account = await connect()
    const names = ['getConfluenceContent', 'searchConfluence', 'updateConfluenceContent']

    for (const name of names) expect((await use(account, name)).status).toBe(200)
    expect(sent()).toEqual(names)
    expect(asked).toEqual([])
  })

  test('a public link goes out only after a yes on the card', async () => {
    const account = await connect()

    for (answer of ['rejected', 'unanswered'] as const)
      expect((await use(account, 'enableConfluencePublicLink')).text).toContain('Not done')
    expect(sent()).toEqual([])
    answer = 'approved'
    await use(account, 'enableConfluencePublicLink')
    expect(sent()).toEqual(['enableConfluencePublicLink'])
    expect(asked).toHaveLength(3)
  })

  test('an account connected only to read writes nothing', async () => {
    const account = await connect('read:confluence:agent-interface offline_access')

    expect((await use(account, 'getConfluenceContent')).status).toBe(200)
    expect((await use(account, 'createConfluenceContent')).text).toContain('connect it again')
    expect(sent()).toEqual(['getConfluenceContent'])
  })

  test('a colleague never uses the account, and an unlisted tool is refused', async () => {
    const account = await connect()

    expect((await use(account, 'getConfluenceContent', otherId)).status).toBeGreaterThanOrEqual(400)
    await use(account, 'getJiraIssue')
    expect(sent()).toEqual([])
  })
})
