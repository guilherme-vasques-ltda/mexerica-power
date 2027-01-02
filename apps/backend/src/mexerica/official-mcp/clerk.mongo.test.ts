import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'

import { disconnectAccount, listForPerson, setAccountBot } from './connections'
import { completeSignIn, finishCallback, startSignIn } from './flow'
import { fakeProvider } from './provider.fixture'
import { OFFICIAL_MCP_PROVIDERS } from './providers'
import { createOfficialMcpProxyHandler } from './proxy'
import { officialMcpClients, officialMcpConnections, officialMcpPending } from './store'
import { accessTokenFor } from './tokens'

import type { OfficialMcpPending } from './store'
import type { AgentRef } from '@/lib/agents/identity'

const clerk = OFFICIAL_MCP_PROVIDERS.clerk
const teamId = new ObjectId().toHexString()
const userId = new ObjectId().toHexString()
const otherId = new ObjectId().toHexString()
const conversation = new ObjectId().toHexString()
const bot = new ObjectId().toHexString()
const initiator = 'i'.repeat(43)
const person = { teamId, userId, provider: clerk.id }
const settings = config.mexericaOfficialMcp
const publicUrl = config.agent.publicBackendUrl

const APPS: Record<string, string[]> = { 'Loja Norte': ['Site'], 'Loja Sul': ['Painel', 'App'] }

/** Clerk in memory: each access token covers the workspaces picked on its page. */
function fakeClerk() {
  const oauth = fakeProvider(clerk)
  const picked = new Map<string, string[]>()
  const ran: string[] = []
  let next: string[] = []
  let cut = false

  const answer = (bearer: string, body: string) => {
    const { id, params } = JSON.parse(body)
    const covered = picked.get(bearer) ?? []
    const wanted = params.arguments.workspace ?? (covered.length === 1 ? covered[0] : undefined)
    const text = (value: unknown, isError = false) =>
      Response.json({
        jsonrpc: '2.0',
        id,
        result: { isError, content: [{ type: 'text', text: JSON.stringify(value) }] },
      })

    ran.push(params.name)
    if (cut)
      return new Response(
        new ReadableStream({
          pull(controller) {
            controller.enqueue(new TextEncoder().encode('{"jsonrpc":"2.0","id":9,"result":{"con'))
            controller.error(new Error('connection reset'))
          },
        }),
        { headers: { 'content-type': 'application/json' } },
      )
    if (params.name === 'whoami') return text({ workspaces: covered })

    return covered.includes(wanted) ? text(APPS[wanted]) : text({ workspaces: covered }, true)
  }

  return {
    oauth,
    ran,
    cutAnswers: () => {
      cut = true
    },
    pick: (...workspaces: string[]) => {
      next = workspaces
    },
    fetch: (async (
      url: string,
      init: { body?: string | Uint8Array; headers?: Record<string, string> },
    ) => {
      if (url === clerk.resource)
        return answer(
          new Headers(init.headers).get('authorization') ?? '',
          typeof init.body === 'string' ? init.body : new TextDecoder().decode(init.body),
        )
      const response = await oauth.fetch(url, init as never)

      if (url === clerk.token && response.ok) {
        const { access_token } = (await response.clone().json()) as { access_token: string }

        picked.set(`Bearer ${access_token}`, next)
      }

      return response
    }) as never,
  }
}

let fake: ReturnType<typeof fakeClerk>
const deps = () => ({ fetch: fake.fetch })

async function connect(workspaces: string[], target?: OfficialMcpPending['target']) {
  fake.pick(...workspaces)
  const started = await startSignIn({ ...person, initiator, ...(target && { target }) }, deps())
  const back = await finishCallback(clerk.id, fake.oauth.approve(started.authorizeUrl), deps())

  if (!('code' in back)) throw new Error(back.error)

  return completeSignIn({ ...person, state: back.state, code: back.code, initiator }, deps())
}

function call(agent: AgentRef, connection: string, name: string, args: object = {}) {
  const app = new Hono<{ Variables: { agent: AgentRef; teamId: string } }>()

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('agent', agent)
    c.set('teamId', teamId)
    await next()
  })
  app.post(
    '/official-mcp/:provider/:connection',
    createOfficialMcpProxyHandler({
      upstream: fake.fetch,
      fetch: fake.fetch,
      membership: (async () => ({ role: 'MEMBER' })) as never,
    }) as never,
  )

  return app.request(`/official-mcp/clerk/${connection}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 9,
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  })
}
const owner = { userId, sessionId: conversation }
const asBot = { userId, sessionId: bot }

// Real Mongo, never the default database.
describe.skipIf(!process.env.TEST_MONGODB_URI)('Clerk on MongoDB', () => {
  beforeAll(async () => {
    if (
      config.mongoUri !== process.env.TEST_MONGODB_URI ||
      !/^nuphos_test(?:_|$)/u.test(config.mongoDb)
    )
      throw new Error('Use an isolated nuphos_test database')
    await connectDb()
  })

  afterAll(async () => {
    config.mexericaOfficialMcp = settings
    config.agent.publicBackendUrl = publicUrl
    await closeDb()
  })

  beforeEach(async () => {
    config.mexericaOfficialMcp = {
      ...settings,
      enabled: true,
      providers: [clerk.id],
      encryptionKey: '11'.repeat(32),
      encryptionKeyPrevious: undefined,
      encryptionKeyId: 'test',
    }
    config.agent.publicBackendUrl = 'https://api.example.test'
    fake = fakeClerk()
    await teams().insertOne({
      _id: new ObjectId(teamId),
      name: 'Team',
      avatarUrl: '',
      ownerID: new ObjectId(),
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
      { sessionId: conversation, userId, teamId, createdAt: new Date() },
      { sessionId: bot, userId, teamId, avatar: 'bot', createdAt: new Date() },
    ] as never)
  })

  afterEach(async () => {
    await Promise.all([
      officialMcpConnections().deleteMany({ teamId }),
      officialMcpPending().deleteMany({ teamId }),
      officialMcpClients().deleteMany({ provider: clerk.id }),
      agentConversations().deleteMany({ teamId }),
      teams().deleteOne({ _id: new ObjectId(teamId) }),
    ])
  })

  test('an approved sign-in keeps the narrow grant and lists only its workspace', async () => {
    const account = await connect(['Loja Norte'])

    expect(account).toMatchObject({ scopes: [...clerk.scopes], botIds: [] })
    const listed = await call(owner, account.id, 'list_applications')

    expect(await listed.text()).toContain('Site')
    const other = await call(owner, account.id, 'list_applications', { workspace: 'Loja Sul' })

    expect(await other.json()).toMatchObject({ result: { isError: true } })
  })

  test('a refused consent and a wider grant leave no account', async () => {
    const start = () => startSignIn({ ...person, initiator }, deps())
    const state = new URL((await start()).authorizeUrl).searchParams.get('state')!

    expect(await finishCallback(clerk.id, { state, error: 'access_denied' }, deps())).toEqual({
      error: 'access_denied',
    })
    fake.oauth.state.grantScope = `${clerk.scopes.join(' ')} applications:manage`
    const back = fake.oauth.approve((await start()).authorizeUrl)

    expect(await finishCallback(clerk.id, back, deps())).toEqual({
      error: 'official_mcp_exchange_failed',
    })
    expect(await officialMcpConnections().countDocuments({ teamId })).toBe(0)
  })

  test('with several workspaces shared, Clerk asks which one instead of guessing', async () => {
    const account = await connect(['Loja Norte', 'Loja Sul'])
    const unnamed = await call(owner, account.id, 'list_applications')

    expect(await unnamed.json()).toMatchObject({ result: { isError: true } })
    const named = await call(owner, account.id, 'list_applications', { workspace: 'Loja Sul' })

    expect(await named.text()).toContain('Painel')
  })

  test('a Bot reads only the account allowed to it, and never what is not classified', async () => {
    const first = await connect(['Loja Norte'])
    const second = await connect(['Loja Sul'], { kind: 'add' })

    expect((await call(asBot, first.id, 'whoami')).status).toBe(403)
    await setAccountBot({ ...person, connection: first.id, botId: bot, allowed: true })
    expect(await (await call(asBot, first.id, 'whoami')).text()).toContain('Loja Norte')
    expect((await call(asBot, second.id, 'whoami')).status).toBe(403)
    expect(
      (await call({ userId: otherId, sessionId: conversation }, first.id, 'whoami')).status,
    ).toBe(403)
    for (const name of ['list_users', 'create_application', 'a_tool_added_later'])
      expect(await (await call(asBot, first.id, name)).json()).toMatchObject({
        error: { code: -32001 },
      })
    expect(fake.ran).toEqual(['whoami'])
    await setAccountBot({ ...person, connection: first.id, botId: bot, allowed: false })
    expect((await call(asBot, first.id, 'whoami')).status).toBe(403)
  })

  test('an answer cut on the way is reported as incomplete and not asked again', async () => {
    const account = await connect(['Loja Norte'])

    fake.cutAnswers()
    const answered = await call(owner, account.id, 'list_applications')

    expect(await answered.json()).toMatchObject({
      id: 9,
      result: {
        isError: true,
        structuredContent: { connectorDiagnostic: { appName: 'Clerk', incomplete: true } },
      },
    })
    expect(fake.ran).toEqual(['list_applications'])
  })

  test('access revoked at Clerk asks to sign in again; disconnecting revokes and stops', async () => {
    const account = await connect(['Loja Norte'])
    const _id = new ObjectId(account.id)

    fake.oauth.state.refreshAnswer = Response.json({ error: 'invalid_grant' }, { status: 400 })
    await expect(
      accessTokenFor(_id, { ...deps(), now: () => Date.now() + 2 * 3_600_000 }),
    ).rejects.toMatchObject({ code: 'official_mcp_reconnect' })
    expect((await call(owner, account.id, 'whoami')).status).toBe(403)

    const again = await connect(['Loja Norte'], { kind: 'replace', connectionId: account.id })

    // Withdrawn from the server, the account can still be seen and disconnected.
    config.mexericaOfficialMcp = { ...config.mexericaOfficialMcp, providers: ['titanos'] }
    expect((await call(owner, again.id, 'whoami')).status).toBe(404)
    expect((await listForPerson(person)).find(({ id }) => id === clerk.id)).toMatchObject({
      available: false,
      connections: [{ id: again.id }],
    })
    expect(await disconnectAccount({ ...person, connection: again.id }, deps())).toEqual({
      revoked: true,
    })
    expect(fake.oauth.state.revoked).toHaveLength(2)
    config.mexericaOfficialMcp = { ...config.mexericaOfficialMcp, providers: [clerk.id] }
    expect((await call(owner, again.id, 'whoami')).status).toBe(403)
  })
})
