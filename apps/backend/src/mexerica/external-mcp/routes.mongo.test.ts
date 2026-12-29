// Another app reading a person's Bots over MCP, against a real MongoDB and the official MCP client,
// on fictional data in a throwaway database. Runs when TEST_MONGODB_URI is set.
import { createHash, randomBytes } from 'node:crypto'

import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { MongoClient, ObjectId } from 'mongodb'

import { errorHandler } from '@/lib/errors'
import { real as realRunStore, useAgentRunStore } from '@/lib/test/doubles/agent-run-store'
import { useDb } from '@/lib/test/doubles/db'
import { useEmailOtp } from '@/lib/test/doubles/email-otp'
import { limitRequestBody } from '@/mexerica/request-body-limit'

import type { OAuthClientProvider } from '@modelcontextprotocol/client'
import type { Db } from 'mongodb'

const uri = process.env.TEST_MONGODB_URI
const useFixtureDb = useDb({})
const useRunStore = useAgentRunStore({})
const useOtp = useEmailOtp({})
const BASE = 'https://mexerica.test'
const RESOURCE = `${BASE}/mexerica/mcp`
const BACK = 'https://app.example/back'
const [ana, bia] = [new ObjectId(), new ObjectId()]
const [team, otherTeam] = [new ObjectId(), new ObjectId()]
const ANA = ana.toHexString()
const TEAM = team.toHexString()
const LONG_AGO = new Date('2026-01-01T00:00:00Z')

const person = (_id: ObjectId, name: string) => ({
  _id,
  email: `${name}@example.com`,
  name,
  username: name,
  avatarURL: '',
  language: 'pt-BR',
  createdAt: LONG_AGO,
  updatedAt: LONG_AGO,
})
const bot = (sessionId: string, title: string, over: object = {}) => ({
  sessionId,
  title,
  userId: ANA,
  teamId: TEAM,
  avatar: 'robot',
  ...over,
})
const member = (userId: ObjectId) => ({ userId, role: 'EDITOR', joinedAt: LONG_AGO })
const teamDoc = (_id: ObjectId, name: string, members: ObjectId[]) => ({
  _id,
  name,
  avatarUrl: '',
  ownerID: members[0],
  contactEmails: [],
  members: members.map(member),
  createdAt: LONG_AGO,
  updatedAt: LONG_AGO,
})
const CONVERSATIONS = [
  bot('sales', 'Vendas'),
  bot('support', 'Suporte <b>'),
  bot('hidden', 'Não escolhido'),
  bot('archived', 'Arquivado', { archivedAt: LONG_AGO }),
  bot('teammate', 'Bot da Bia', { userId: bia.toHexString() }),
  bot('elsewhere', 'Bot de outra equipe', { teamId: otherTeam.toHexString() }),
  bot('task', 'Uma tarefa', { avatar: undefined }),
]

const pkce = () => {
  const verifier = randomBytes(32).toString('base64url')

  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') }
}

type Keys = { access_token: string; refresh_token: string; expires_in: number; scope: string }

describe.skipIf(!uri)('another app reading Bots, against MongoDB', () => {
  let mongo: MongoClient
  let database: Db
  let app: Hono
  let open = true
  let createSession: (userId: string) => Promise<string>
  let session = ''

  beforeAll(async () => {
    mongo = new MongoClient(uri!)
    database = mongo.db(`external_mcp_test_${randomBytes(8).toString('hex')}`)
    useFixtureDb({ db: () => database })
    const { createExternalMcp } = await import('./routes')
    const { requireAuth } = await import('@/middleware/auth/core')
    const { createUserSession } = await import('@/lib/identity/sessions')
    const { setupExternalMcpIndexes } = await import('./store')
    const parts = createExternalMcp(requireAuth, {
      baseUrl: () => BASE,
      available: () => open,
      manageable: () => true,
    })

    createSession = createUserSession
    app = new Hono()
    app.use('*', limitRequestBody)
    app.route('/mexerica/mcp', parts.resource)
    app.route('/mexerica/oauth', parts.issuer)
    app.route('/.well-known', parts.discovery)
    app.onError(errorHandler)
    await setupExternalMcpIndexes()
  })

  beforeEach(async () => {
    open = true
    useFixtureDb({ db: () => database })
    useRunStore({ ...realRunStore, getActiveAgentRunForSession: async () => null })
    for (const { name } of await database.listCollections().toArray())
      await database.collection(name).deleteMany({})
    await database.collection('users').insertMany([person(ana, 'ana'), person(bia, 'bia')])
    await database
      .collection('teams')
      .insertMany([teamDoc(team, 'Pomar', [ana, bia]), teamDoc(otherTeam, 'Horta', [ana])])
    await database.collection('agent_conversations').insertMany(CONVERSATIONS)
    session = await createSession(ANA)
  })

  afterAll(async () => {
    await database.dropDatabase()
    await mongo.close()
  })

  const cookie = (token = session) => ({ Cookie: `__Host-nuphos-social=${token}` })
  const form = (path: string, fields: [string, string][], headers: Record<string, string> = {}) =>
    app.request(`${BASE}/mexerica/oauth${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers },
      body: new URLSearchParams(fields).toString(),
    })
  const register = async (uris: unknown = [BACK], name: unknown = 'App de Teste') =>
    app.request(`${BASE}/mexerica/oauth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ redirect_uris: uris, client_name: name }),
    })
  const newClient = async () =>
    ((await (await register()).json()) as { client_id: string }).client_id
  const authorize = (clientId: string, challenge: string, over: Record<string, string> = {}) =>
    app.request(
      `${BASE}/mexerica/oauth/authorize?${new URLSearchParams({
        response_type: 'code',
        client_id: clientId,
        redirect_uri: BACK,
        state: 'st',
        code_challenge: challenge,
        code_challenge_method: 'S256',
        resource: RESOURCE,
        ...over,
      })}`,
    )
  const handleOf = (res: Response) =>
    new URL(res.headers.get('Location')!, BASE).searchParams.get('request')!
  const answer = (handle: string, over: [string, string][] = [], headers = cookie()) =>
    form(
      '/consent',
      over.length
        ? [['request', handle], ...over]
        : [
            ['request', handle],
            ['account', ANA],
            ['team', TEAM],
            ['bot', 'sales'],
            ['bot', 'support'],
            ['duration', 'day'],
            ['decision', 'allow'],
          ],
      headers,
    )
  const trade = (fields: Record<string, string>) =>
    form('/token', Object.entries({ resource: RESOURCE, ...fields }))

  /** A whole approval, up to the code the app gets back. */
  async function approve(clientId?: string) {
    const id = clientId ?? (await newClient())
    const { verifier, challenge } = pkce()
    const done = await answer(handleOf(await authorize(id, challenge)))
    const back = new URL(done.headers.get('Location')!)

    expect(done.status).toBe(303)
    expect(back.origin + back.pathname).toBe(BACK)
    expect(back.searchParams.get('state')).toBe('st')
    expect(back.searchParams.get('iss')).toBe(`${BASE}/mexerica/oauth`)

    return {
      grant_type: 'authorization_code',
      client_id: id,
      redirect_uri: BACK,
      code_verifier: verifier,
      code: back.searchParams.get('code')!,
    }
  }
  async function connect(clientId?: string) {
    const fields = await approve(clientId)
    const res = await trade(fields)

    expect(res.status).toBe(200)

    return { ...((await res.json()) as Keys), clientId: fields.client_id, code: fields }
  }
  const call = (key: string | null, body: object, headers: Record<string, string> = {}) =>
    app.request(RESOURCE, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...(key ? { Authorization: `Bearer ${key}` } : {}),
        ...headers,
      },
      body: JSON.stringify(body),
    })
  const list = (key: string | null, headers: Record<string, string> = {}) =>
    call(
      key,
      { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'bots_list', arguments: {} } },
      { 'MCP-Protocol-Version': '2025-11-25', ...headers },
    )
  const botsOf = async (key: string) => {
    const res = await list(key)

    expect(res.status).toBe(200)

    const [, data] = /^data: (\{.*\})$/mu.exec(await res.text())!

    return (JSON.parse(data!) as { result: { structuredContent: { bots: unknown[] } } }).result
      .structuredContent.bots
  }
  const connections = async (token = session, id = '', method = 'GET') =>
    app.request(`${BASE}/mexerica/oauth/connections${id}`, {
      method,
      headers: { Authorization: `Bearer ${token}` },
    })
  const listed = async () =>
    ((await (await connections()).json()) as { connections: { id: string }[] }).connections

  test.each(['2025-11-25', '2026-07-28'])(
    'the official client signs in and reads only the chosen Bots, on revision %s',
    async (revision) => {
      let keys: Parameters<OAuthClientProvider['saveTokens']>[0] | undefined
      let registered: Awaited<ReturnType<OAuthClientProvider['clientInformation']>>
      let verifier = ''
      let sentTo: URL | undefined
      const provider: OAuthClientProvider = {
        redirectUrl: BACK,
        clientMetadata: { client_name: 'Assistente', redirect_uris: [BACK] },
        clientInformation: () => registered,
        saveClientInformation: (info) => {
          registered = info
        },
        tokens: () => keys,
        saveTokens: (tokens) => {
          keys = tokens
        },
        redirectToAuthorization: (url) => {
          sentTo = url
        },
        saveCodeVerifier: (value) => {
          verifier = value
        },
        codeVerifier: () => verifier,
      }
      const fetchApp = (async (input: string | URL, init?: RequestInit) =>
        app.fetch(new Request(String(input), init))) as typeof fetch
      const transport = () =>
        new StreamableHTTPClientTransport(new URL(RESOURCE), {
          authProvider: provider,
          fetch: fetchApp,
        })
      const client = () =>
        new Client(
          { name: 'assistente', version: '1.0.0' },
          revision === '2026-07-28'
            ? { versionNegotiation: { mode: { pin: revision } } }
            : { supportedProtocolVersions: [revision] },
        )
      const first = transport()

      expect(
        await client()
          .connect(first)
          .then(
            () => 'in',
            () => 'sent to sign in',
          ),
      ).toBe('sent to sign in')
      expect(sentTo!.searchParams.get('resource')).toBe(RESOURCE)
      const asked = await app.request(sentTo!.toString())
      const done = await answer(handleOf(asked))

      await first.finishAuth(new URL(done.headers.get('Location')!).searchParams)
      const signedIn = client()

      await signedIn.connect(transport())
      const { tools } = await signedIn.listTools()

      expect(tools.map(({ name }) => name)).toEqual(['bots_list'])
      expect(tools[0]!.annotations?.readOnlyHint).toBe(true)
      const result = await signedIn.callTool({ name: 'bots_list', arguments: {} })

      expect(result.structuredContent).toEqual({
        bots: [
          { name: 'Suporte <b>', state: 'idle' },
          { name: 'Vendas', state: 'idle' },
        ],
      })
      await signedIn.close()
    },
  )

  test('an app that asks for another revision is offered one spoken here, and no call goes in another', async () => {
    const { access_token } = await connect()

    for (const requested of ['2025-06-18', '2024-11-05', '1999-01-01']) {
      const res = await call(access_token, {
        jsonrpc: '2.0',
        id: 7,
        method: 'initialize',
        params: {
          protocolVersion: requested,
          capabilities: {},
          clientInfo: { name: 'x', version: '1' },
        },
      })

      expect(res.status).toBe(200)
      expect(await res.text()).toContain('"protocolVersion":"2025-11-25"')
      expect((await list(access_token, { 'MCP-Protocol-Version': requested })).status).toBe(400)
    }
  })

  test('no stream stays open past its request', async () => {
    const { access_token } = await connect()
    const meta = {
      'io.modelcontextprotocol/protocolVersion': '2026-07-28',
      'io.modelcontextprotocol/clientCapabilities': {},
    }
    const listen = await call(
      access_token,
      {
        jsonrpc: '2.0',
        id: 3,
        method: 'subscriptions/listen',
        params: { notifications: { toolsListChanged: true }, _meta: meta },
      },
      { 'MCP-Protocol-Version': '2026-07-28', 'Mcp-Method': 'subscriptions/listen' },
    )

    expect(await listen.text()).toContain('"error"')
    const stream = await app.request(RESOURCE, {
      headers: { Authorization: `Bearer ${access_token}`, Accept: 'text/event-stream' },
    })

    expect(stream.status).toBe(405)
  })

  test('the state says working, waiting for you or idle, and reading changes no Bot', async () => {
    const { access_token } = await connect()
    const conversations = database.collection('agent_conversations')

    await conversations.updateOne(
      { sessionId: 'support' },
      {
        $set: {
          inputRequests: [
            {
              id: 'q',
              status: 'open',
              question: 'segredo',
              askedAt: new Date(),
              category: 'decision',
            },
          ],
        },
      },
    )
    useRunStore({
      ...realRunStore,
      getActiveAgentRunForSession: async (_user: string, id: string) =>
        id === 'sales' ? { runtimeOwned: false } : null,
    })
    const before = await conversations.find().toArray()

    expect(await botsOf(access_token)).toEqual([
      { name: 'Suporte <b>', state: 'waiting_for_you' },
      { name: 'Vendas', state: 'working' },
    ])
    expect(await conversations.find().toArray()).toEqual(before)
  })

  test('nobody but a signed-in person sees a team or a Bot, and nothing comes marked', async () => {
    const { challenge } = pkce()
    const handle = handleOf(await authorize(await newClient(), challenge))
    const page = (headers?: Record<string, string>) =>
      app.request(`${BASE}/mexerica/oauth/consent?request=${handle}`, { headers })
    const { signNuphosToken } = await import('@/lib/identity/token')
    const run = signNuphosToken(ANA, 600)

    for (const headers of [undefined, cookie('nus_forged'), cookie(run)]) {
      const html = await (await page(headers)).text()

      expect(html).not.toContain('Vendas')
      expect(html).not.toContain('Pomar')
      expect(html).toContain('action="/mexerica/oauth/sign-in"')
    }
    const teams = await (await page(cookie())).text()

    expect(teams).toContain('Pomar')
    expect(teams).not.toContain('Vendas')
    const res = await app.request(`${BASE}/mexerica/oauth/consent?request=${handle}&team=${TEAM}`, {
      headers: cookie(),
    })
    const html = await res.text()

    for (const shown of ['Vendas', 'Suporte &lt;b&gt;', 'Não escolhido', 'app.example'])
      expect(html).toContain(shown)
    for (const kept of ['Arquivado', 'Bot da Bia', 'Bot de outra equipe', 'Uma tarefa', ' checked'])
      expect(html).not.toContain(kept)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(res.headers.get('X-Frame-Options')).toBe('DENY')
    expect(res.headers.get('Content-Security-Policy')).toContain(
      "form-action 'self' https://app.example;",
    )
  })

  test('denying, an incomplete choice and a Bot that is not theirs create no connection', async () => {
    const { challenge } = pkce()
    const clientId = await newClient()
    const handle = handleOf(await authorize(clientId, challenge))
    const base: [string, string][] = [
      ['account', ANA],
      ['team', TEAM],
      ['decision', 'allow'],
    ]
    const day: [string, string] = ['duration', 'day']

    for (const extra of [
      [day],
      [['bot', 'sales']],
      [
        ['bot', 'sales'],
        ['duration', 'forever'],
      ],
      [
        ['bot', 'sales'],
        ['duration', 'constructor'],
      ],
      ...['teammate', 'archived', 'elsewhere', 'task', 'missing'].map((id) => [['bot', id], day]),
      [['bot', 'sales'], ['bot', 'teammate'], day],
    ] as [string, string][][])
      expect((await answer(handle, [...base, ...extra])).status).toBe(400)
    const asBia: [string, string][] = [
      ['account', bia.toHexString()],
      ['team', TEAM],
      ['bot', 'teammate'],
      day,
      ['decision', 'allow'],
    ]

    expect((await answer(handle, asBia)).status).toBe(400)
    const elsewhere = { ...cookie(), 'Sec-Fetch-Site': 'same-site' }

    expect((await answer(handle, [], elsewhere)).status).toBe(403)
    const denied = await answer(handle, [
      ['account', ANA],
      ['decision', 'deny'],
    ])
    const back = new URL(denied.headers.get('Location')!)

    expect(back.searchParams.get('error')).toBe('access_denied')
    expect(back.searchParams.has('code')).toBe(false)
    expect((await answer(handle)).status).toBe(400)
    expect(await listed()).toEqual([])
    expect(await database.collection('mexerica_external_mcp_keys').countDocuments()).toBe(0)
  })

  test('only a checked return address, S256 and this resource start a request', async () => {
    for (const uris of [
      [],
      ['http://app.example/back'],
      ['data:text/html,back'],
      ['https://app.example/back#x'],
      ['https://user:pass@app.example/back'],
      [BACK, 'http://10.0.0.1/back'],
      'https://app.example/back',
    ])
      expect((await register(uris)).status).toBe(400)
    const id = await newClient()
    const { challenge } = pkce()

    for (const redirect of ['https://evil.example/back', `${BACK}/more`, `${BACK}?a=1`, '']) {
      const res = await authorize(id, challenge, { redirect_uri: redirect })

      expect(res.status).toBe(400)
      expect(res.headers.get('Location')).toBeNull()
    }
    expect((await authorize('mxa_unknown', challenge)).status).toBe(400)
    // A wrong request stops here: a link to this server never forwards to an app's address.
    const wrong: Record<string, string>[] = [
      { code_challenge_method: 'plain' },
      { code_challenge: '' },
      { resource: `${BASE}/mcp` },
      { resource: '' },
      { scope: 'mcp' },
      { response_type: 'token' },
    ]

    for (const over of wrong) {
      const res = await authorize(id, challenge, over)

      expect(res.status).toBe(400)
      expect(res.headers.get('Location')).toBeNull()
    }
  })

  test('a code works once, for its own app, address, proof and resource', async () => {
    const other = await newClient()

    const wrongs: Record<string, string>[] = [
      { client_id: other },
      { redirect_uri: 'https://app.example/other' },
      { code_verifier: pkce().verifier },
      { resource: `${BASE}/mcp` },
      { code: 'nope' },
    ]

    for (const wrong of wrongs) {
      const res = await trade({ ...(await approve()), ...wrong })

      expect(res.status).toBe(400)
    }
    expect(await listed()).toEqual([])
    const keys = await connect()

    expect(keys.scope).toBe('bots:list')
    expect(keys.expires_in).toBeLessThanOrEqual(600)
    expect((await trade(keys.code)).status).toBe(400)
    expect((await list(keys.access_token)).status).toBe(401)
  })

  test('renewing turns the key over, and an old key seen again ends the connection', async () => {
    const first = await connect()
    const renew = (key: string, clientId = first.clientId) =>
      trade({ grant_type: 'refresh_token', client_id: clientId, refresh_token: key })

    expect((await renew(first.refresh_token, await newClient())).status).toBe(400)
    expect((await renew(first.access_token)).status).toBe(400)
    const second = (await (await renew(first.refresh_token)).json()) as Keys

    expect(await botsOf(second.access_token)).toHaveLength(2)
    expect((await list(second.refresh_token)).status).toBe(401)
    expect((await renew(first.refresh_token)).status).toBe(400)
    expect((await list(second.access_token)).status).toBe(401)
    expect((await renew(second.refresh_token)).status).toBe(400)
    expect(await listed()).toEqual([])
  })

  test('no other key opens the resource, and a web page is refused', async () => {
    const { access_token } = await connect()
    const { signAccessToken } = await import('@/lib/oauth/tokens')
    const legacy = signAccessToken({
      approvedAt: new Date(),
      grantId: '',
      issuer: BASE,
      resource: RESOURCE,
      userId: ANA,
      clientId: 'x',
      scope: 'bots:list',
      ttlSec: 600,
    })

    for (const key of [
      null,
      session,
      legacy,
      'nuk_generic_key_000000000000',
      `sk-${'0'.repeat(40)}`,
    ])
      expect((await list(key)).status).toBe(401)
    const refused = await list(null)

    expect(refused.headers.get('WWW-Authenticate')).toBe(
      `Bearer resource_metadata="${BASE}/.well-known/oauth-protected-resource/mexerica/mcp", scope="bots:list"`,
    )
    expect((await list(access_token, { Origin: 'https://evil.example' })).status).toBe(403)
    expect((await connections(access_token)).status).toBe(401)
  })

  test('the person sees the connection and ends it at once; nobody else can', async () => {
    const first = await connect()

    await botsOf(first.access_token)
    const { access_token } = await connect(first.clientId)

    expect((await list(first.access_token)).status).toBe(401)
    const [connection, ...more] = await listed()

    expect(more).toEqual([])
    expect(connection).toMatchObject({
      app: 'App de Teste',
      destination: 'app.example',
      team: 'Pomar',
      bots: ['Suporte <b>', 'Vendas'],
      lastReadAt: null,
    })
    const biaSession = await createSession(bia.toHexString())

    expect((await connections(biaSession, `/${connection!.id}`, 'DELETE')).status).toBe(404)
    await form('/manage', [['connection', connection!.id]], cookie(biaSession))
    expect(await botsOf(access_token)).toHaveLength(2)
    open = false
    expect((await list(access_token)).status).toBe(404)
    expect((await connections(session, `/${connection!.id}`, 'DELETE')).status).toBe(200)
    open = true
    expect((await list(access_token)).status).toBe(401)
    expect(await listed()).toEqual([])
  })

  test('signing out everywhere ends every connection, even one given in that same second', async () => {
    const { signOutEverywhere } = await import('@/lib/identity/password')
    const everywhere = async () => {
      await database
        .collection('users')
        .updateOne({ _id: ana }, { $set: { sessionsInvalidBefore: Math.floor(Date.now() / 1000) } })
      await signOutEverywhere(ANA)
    }
    const { access_token, refresh_token, clientId } = await connect()
    const waiting = await approve()

    await everywhere()
    expect((await list(access_token)).status).toBe(401)
    expect(
      (await trade({ grant_type: 'refresh_token', client_id: clientId, refresh_token })).status,
    ).toBe(400)
    expect((await trade(waiting)).status).toBe(400)
    expect(await database.collection('mexerica_external_mcp_connections').countDocuments()).toBe(0)
    expect(await database.collection('mexerica_external_mcp_keys').countDocuments()).toBe(0)

    // The same, landing in the middle of an answer and in the middle of a trade.
    const during = (collection: string, moment: 'before' | 'after') => {
      let once = true

      useFixtureDb({
        db: () =>
          new Proxy(database, {
            get(target, name) {
              if (name !== 'collection') return Reflect.get(target, name) as unknown

              return (asked: string) => {
                const real = target.collection(asked)

                if (asked !== collection || !once) return real

                return new Proxy(real, {
                  get(rows, method) {
                    const value = Reflect.get(rows, method) as unknown

                    if (typeof value !== 'function') return value
                    if (method !== 'insertOne') return value.bind(rows) as unknown

                    return async (row: object) => {
                      once = false
                      if (moment === 'before') await everywhere()
                      const inserted = await rows.insertOne(row)

                      if (moment === 'after') await everywhere()

                      return inserted
                    }
                  },
                })
              }
            },
          }),
      })
    }

    for (const moment of ['before', 'after'] as const) {
      useFixtureDb({ db: () => database })
      session = await createSession(ANA)
      const handle = handleOf(await authorize(await newClient(), pkce().challenge))

      during('mexerica_external_mcp_keys', moment)
      const refused = await answer(handle)

      expect(refused.status).toBe(400)
      expect(refused.headers.get('Location')).toBeNull()
      expect(await database.collection('mexerica_external_mcp_keys').countDocuments()).toBe(0)

      useFixtureDb({ db: () => database })
      session = await createSession(ANA)
      const code = await approve()

      during('mexerica_external_mcp_connections', moment)
      expect((await trade(code)).status).toBe(400)
      expect(await database.collection('mexerica_external_mcp_connections').countDocuments()).toBe(
        0,
      )
    }
  })

  test('an account asked to be deleted connects no new app, whatever was already on its way', async () => {
    const asks = database.collection<{ _id: string; status: string }>('account_deletion_requests')
    const { access_token, refresh_token, clientId } = await connect()
    const waiting = await approve()
    const handle = handleOf(await authorize(await newClient(), pkce().challenge))

    await asks.insertOne({ _id: ANA, status: 'requested' })
    const page = await app.request(
      `${BASE}/mexerica/oauth/consent?request=${handle}&team=${TEAM}`,
      {
        headers: cookie(),
      },
    )
    const html = await page.text()

    expect(html).toContain('Você pediu para excluir esta conta')
    expect(html).toContain('value="deny"')
    for (const kept of ['Pomar', 'Vendas', 'value="allow"']) expect(html).not.toContain(kept)
    const allowed = await answer(handle)

    expect(allowed.status).toBe(400)
    expect(allowed.headers.get('Location')).toBeNull()
    expect(await allowed.text()).toContain('Você pediu para excluir esta conta')
    expect((await trade(waiting)).status).toBe(400)
    expect((await list(access_token)).status).toBe(401)
    expect(
      (await trade({ grant_type: 'refresh_token', client_id: clientId, refresh_token })).status,
    ).toBe(400)

    // Someone else's request changes nothing here.
    await asks.deleteMany({})
    await asks.insertOne({ _id: bia.toHexString(), status: 'requested' })
    expect((await answer(handle)).status).toBe(303)
  })

  test('ending every connection of a person finds the keys by index', async () => {
    const plan = await database
      .collection('mexerica_external_mcp_keys')
      .find({ userId: ANA })
      .explain('queryPlanner')

    expect(JSON.stringify(plan)).toContain('external_mcp_person')
  })

  test('a large body or a batch is refused, and renewing has a limit per connection', async () => {
    const { access_token, refresh_token, clientId } = await connect()
    const read = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'bots_list' } }
    const large = await call(access_token, { ...read, pad: 'x'.repeat(1024 * 1024) })

    expect(large.status).toBe(413)
    for (const batch of [[], [read], Array.from({ length: 100 }, () => read)]) {
      const res = await call(access_token, batch)

      expect(res.status).toBe(400)
      expect(await res.json()).toMatchObject({ error: { code: -32600 } })
    }
    let key = refresh_token

    for (let i = 0; i < 60; i++) {
      const res = await trade({
        grant_type: 'refresh_token',
        client_id: clientId,
        refresh_token: key,
      })

      expect(res.status).toBe(200)
      key = ((await res.json()) as Keys).refresh_token
    }
    const over = await trade({
      grant_type: 'refresh_token',
      client_id: clientId,
      refresh_token: key,
    })

    expect(over.status).toBe(429)
    expect(over.headers.get('Retry-After')).toBe('3600')
    // Over the limit is not the end: the key stays unspent and the connection stands.
    expect(await listed()).toHaveLength(1)
  })

  test('signing out on the page ends that session only', async () => {
    const other = await createSession(ANA)

    expect(
      await (await app.request(`${BASE}/mexerica/oauth/manage`, { headers: cookie() })).text(),
    ).toContain('action="/mexerica/oauth/sign-out"')
    expect(
      (await form('/sign-out', [], { ...cookie(), 'Sec-Fetch-Site': 'cross-site' })).status,
    ).toBe(403)
    expect((await connections()).status).toBe(200)
    const out = await form('/sign-out', [], cookie())

    expect(out.status).toBe(303)
    expect(out.headers.get('Set-Cookie')).toMatch(/^__Host-nuphos-social=;.*Max-Age=0/u)
    expect((await connections()).status).toBe(401)
    expect((await connections(other)).status).toBe(200)
  })

  test('the browser page lists and ends connections, and the app can give its key back', async () => {
    const first = await connect()
    const manage = await app.request(`${BASE}/mexerica/oauth/manage`, { headers: cookie() })
    const html = await manage.text()
    const id = /name="connection" value="([^"]+)"/u.exec(html)![1]!

    expect(html).toContain('App de Teste')
    expect((await form('/manage', [['connection', id]], cookie())).status).toBe(303)
    expect((await list(first.access_token)).status).toBe(401)
    const second = await connect()

    await form('/revoke', [
      ['token', second.refresh_token],
      ['client_id', first.clientId],
    ])
    expect(await botsOf(second.access_token)).toHaveLength(2)
    await form('/revoke', [
      ['token', second.refresh_token],
      ['client_id', second.clientId],
    ])
    expect((await list(second.access_token)).status).toBe(401)
  })

  test('each read follows what stands now: Bots, team, account, sign-ins and time', async () => {
    const conversations = database.collection('agent_conversations')
    const { access_token } = await connect()

    await conversations.updateOne({ sessionId: 'sales' }, { $set: { archivedAt: new Date() } })
    expect(await botsOf(access_token)).toEqual([{ name: 'Suporte <b>', state: 'idle' }])
    await conversations.updateOne({ sessionId: 'support' }, { $set: { userId: bia.toHexString() } })
    expect(await botsOf(access_token)).toEqual([])
    const members = (joinedAt: Date, gone = {}) =>
      database
        .collection('teams')
        .updateOne({ _id: team }, { $set: { members: [{ ...member(ana), joinedAt, ...gone }] } })

    await members(LONG_AGO, { deletedAt: new Date() })
    expect((await list(access_token)).status).toBe(401)
    // Back in the team, an earlier permission stays ended.
    await members(new Date(Date.now() + 1000))
    expect((await list(access_token)).status).toBe(401)
    expect(await listed()).toEqual([])
    await members(LONG_AGO)
    expect((await list(access_token)).status).toBe(200)
    const users = database.collection('users')
    const signOut = Math.floor(Date.now() / 1000) + 5

    await users.updateOne({ _id: ana }, { $set: { sessionsInvalidBefore: signOut } })
    expect((await list(access_token)).status).toBe(401)
    await users.updateOne({ _id: ana }, { $unset: { sessionsInvalidBefore: '' } })
    await users.updateOne({ _id: ana }, { $set: { deletedAt: new Date() } })
    expect((await list(access_token)).status).toBe(401)
    await users.updateOne({ _id: ana }, { $unset: { deletedAt: '' } })
    await database
      .collection('mexerica_external_mcp_connections')
      .updateMany({}, { $set: { expiresAt: new Date(Date.now() - 1) } })
    expect((await list(access_token)).status).toBe(401)
  })

  test('deleting the account or the team leaves nothing behind', async () => {
    const { EXTERNAL_MCP_TEAM_DATA } = await import('@/mexerica/team-data/external-mcp-data')
    const kept = async () => [
      await database.collection('mexerica_external_mcp_connections').countDocuments(),
      await database.collection('mexerica_external_mcp_keys').countDocuments(),
    ]

    for (const erase of ['eraseTeam', 'eraseAccount'] as const) {
      await connect()
      expect(await kept()).toEqual([1, 3])
      for (const entry of EXTERNAL_MCP_TEAM_DATA)
        await entry[erase]?.(erase === 'eraseTeam' ? TEAM : ANA)
      expect(await kept()).toEqual([0, 0])
    }
  })

  test('signing in by e-mail opens a session for the page, and a wrong code does not', async () => {
    const { AppError } = await import('@/lib/errors')

    useOtp({
      requestEmailOtp: async () => {},
      verifyEmailOtp: async (_email: string, code: string) => {
        if (code !== '123456') throw new AppError(401, 'invalid_code', 'No')

        return { id: ANA, email: 'ana@example.com', createdAt: LONG_AGO.toISOString() }
      },
    })
    const handle = handleOf(await authorize(await newClient(), pkce().challenge))
    const sent = await form('/sign-in', [
      ['request', handle],
      ['email', 'ana@example.com'],
    ])

    expect(await sent.text()).toContain('name="code"')
    const step = (code: string) =>
      form('/sign-in', [
        ['request', handle],
        ['email', 'ana@example.com'],
        ['code', code],
      ])
    const wrong = await step('000000')

    expect(wrong.status).toBe(400)
    expect(wrong.headers.get('Set-Cookie')).toBeNull()
    const right = await step('123456')

    expect(right.status).toBe(303)
    expect(right.headers.get('Location')).toBe(`/mexerica/oauth/consent?request=${handle}`)
    expect(right.headers.get('Set-Cookie')).toMatch(
      /^__Host-nuphos-social=nus_.*HttpOnly.*Secure.*SameSite=Lax/u,
    )
  })

  test('switched off, nothing new starts and nothing reads', async () => {
    const id = await newClient()
    const { access_token } = await connect(id)

    open = false
    expect((await list(access_token)).status).toBe(404)
    expect((await register()).status).toBe(404)
    expect((await authorize(id, pkce().challenge)).status).toBe(404)
    expect((await trade({ grant_type: 'refresh_token' })).status).toBe(404)
    for (const path of [
      'oauth-protected-resource/mexerica/mcp',
      'oauth-authorization-server/mexerica/oauth',
    ])
      expect((await app.request(`${BASE}/.well-known/${path}`)).status).toBe(404)
    expect(await (await connections()).json()).toMatchObject({
      address: null,
      connections: [{ app: 'App de Teste' }],
    })
  })
})
