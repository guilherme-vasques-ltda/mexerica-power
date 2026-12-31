// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import * as composioClient from '@/lib/composio'
import { mintPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { AppError, errorHandler } from '@/lib/errors'
import { composioToolProvider } from '@/lib/personal-credentials/composio'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useAuthMiddleware } from '@/lib/test/doubles/auth-middleware'
import { useByosSecrets } from '@/lib/test/doubles/byos-secrets'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useDb } from '@/lib/test/doubles/db'
import { useModels } from '@/lib/test/doubles/models'
import { useTokenRevocation } from '@/lib/test/doubles/token-revocation'
import { PROVENANCE_HTML_FOOTER_STYLE } from '@/mexerica/connector-provenance-format'
import * as destinations from '@/mexerica/destinations/store'

import { composioRoutes, personalCredentialTokenRoutes } from './personal-credential-handouts'
import { personalCredentialRoutes } from './personal-credentials'

import type { EncryptedSecret } from '@/lib/byos/secrets'
import type { AuthVariables } from '@/middleware/auth'
import type { Context, Next } from 'hono'

// Gmail and Google Drive through Nuphos's Composio project, for teams without
// their own Google OAuth client. Composio's API is mocked: no key is used.
let tokenRevoked = false
// No address was read outside: what waits for the person is tested with the destinations.
const readOutside = spyOn(destinations, 'readOutside').mockResolvedValue([])

afterAll(() => readOutside.mockRestore())

useTokenRevocation({
  isTokenRevoked: async () => tokenRevoked,
  inheritRevocation: async () => false,
})

type Doc = Record<string, unknown>

const pending: Doc[] = []
const saved: Doc[] = []

function matches(doc: Doc, filter: Doc): boolean {
  return Object.entries(filter).every(([key, value]) => {
    const current = key
      .split('.')
      .reduce<unknown>((entry, part) => (entry as Doc | undefined)?.[part], doc)

    if (value instanceof ObjectId) return value.equals(current as ObjectId)
    if (value && typeof value === 'object' && !(value instanceof Date)) {
      if ('$exists' in value) return (current !== undefined) === value.$exists
      if ('$gt' in value) return (current as Date) > (value.$gt as Date)
    }

    return current === value
  })
}

function collection(rows: Doc[]) {
  return {
    insertOne: (doc: Doc) => Promise.resolve(rows.push(doc)),
    findOne: (filter: Doc) => Promise.resolve(rows.find((doc) => matches(doc, filter)) ?? null),
    find: (filter: Doc) => ({
      toArray: () => Promise.resolve(rows.filter((doc) => matches(doc, filter))),
    }),
    countDocuments: (filter: Doc) =>
      Promise.resolve(rows.filter((doc) => matches(doc, filter)).length),
    findOneAndDelete: (filter: Doc) => {
      const index = rows.findIndex((doc) => matches(doc, filter))

      return Promise.resolve(index < 0 ? null : rows.splice(index, 1)[0])
    },
    findOneAndUpdate: (filter: Doc, update: { $set: Doc; $unset: Doc; $setOnInsert: Doc }) => {
      const doc = rows.find((row) => matches(row, filter))
      const before = doc ? { ...doc } : null

      if (doc) Object.assign(doc, update.$set)
      else rows.push({ ...filter, ...update.$setOnInsert, ...update.$set })
      const row = doc ?? rows.at(-1)!

      for (const key of Object.keys(update.$unset)) delete row[key]

      return Promise.resolve(before)
    },
  }
}

const TEAM = new ObjectId().toHexString()
const OTHER_TEAM = new ObjectId().toHexString()
let teamClient: Doc | null = null

const policies: Doc[] = []
const uses: Doc[] = []
let duringSchema: (() => void) | undefined

useDb({
  db: () => ({
    collection: (name: string) =>
      name === 'mexerica_connection_policies'
        ? collection(policies)
        : { findOne: async () => null },
  }),
})

useModels({
  personalCredentialPendingOAuth: () => collection(pending),
  personalCredentials: () => collection(saved),
  teamByosBindings: () => ({
    findOne: () => Promise.resolve(teamClient ? { googleOAuthClient: teamClient } : null),
  }),
})
const users = new Map<
  string,
  {
    id: string
    name: string
    username: string
    email: string
    avatarURL: string
    language: string
    createdAt: string
  }
>()

useIdentity({
  getTeamMembership: (userId: string, teamId: string) =>
    Promise.resolve(
      [TEAM, OTHER_TEAM].includes(teamId) && userId !== 'outsider'
        ? { role: 'MEMBER', team: { id: teamId, name: 'Acme' } }
        : null,
    ),
  getNuphosUserById: (userId: string) => Promise.resolve(users.get(userId) ?? null),
})
const fakeSeal = (plaintext: string) => ({ plaintext }) as unknown as EncryptedSecret

useByosSecrets({
  decryptGoogleOAuthClientSecret: (e: EncryptedSecret) =>
    (e as unknown as { plaintext: string }).plaintext,
  encryptLinearSecret: fakeSeal,
  decryptLinearSecret: (e: EncryptedSecret) => (e as unknown as { plaintext: string }).plaintext,
})
useAuthMiddleware({
  requireAuth: async (c: Context<{ Variables: AuthVariables }>, next: Next) => {
    c.set('userId', c.req.header('x-test-user') ?? '')
    await next()
  },
})

const saveConfig = {
  ...config.byos.composio,
  publicBackendUrl: config.agent.publicBackendUrl,
  linearKey: config.byos.linear.encryptionKey,
}
const COMPOSIO = { apiKey: 'composio-key' }
const noComposio = { apiKey: undefined }
const authConfigSpy = spyOn(composioClient, 'composioAuthConfigId').mockImplementation(
  async (toolkit) => `ac_${toolkit}`,
)
const previousDirectOAuth = config.byos.mexericaGoogleDirectOAuth
const previousNamedGmailAccounts = config.byos.mexericaGmailAccounts

Object.assign(config.agent, { publicBackendUrl: 'https://api.nuphos.test/' })
// Seals a team-client grant's PKCE verifier.
Object.assign(config.byos.linear, { encryptionKey: 'k' })
afterAll(() => {
  config.byos.mexericaGoogleDirectOAuth = previousDirectOAuth
  config.byos.mexericaGmailAccounts = previousNamedGmailAccounts
  authConfigSpy.mockRestore()
  const { publicBackendUrl, linearKey, ...composio } = saveConfig

  Object.assign(config.byos.composio, composio)
  Object.assign(config.byos.linear, { encryptionKey: linearKey })
  Object.assign(config.agent, { publicBackendUrl })
})

// Composio's API: every request is recorded; the account is ACTIVE unless a test says otherwise.
const requests: { method: string; path: string; key: string | null; body: Doc | null }[] = []
let accountStatus = 'ACTIVE'
const toolAnswers = new Map<string, { body: unknown; status?: number }>()
const toolSchemas = new Map<string, string[] | null>([
  ['GMAIL_FETCH_EMAILS', ['query', 'max_results', 'page_token', 'label_ids']],
  ['GMAIL_FETCH_MESSAGE_BY_THREAD_ID', ['thread_id', 'page_token', 'user_id']],
  [
    'GMAIL_SEND_EMAIL',
    ['recipient_email', 'subject', 'body', 'is_html', 'attachment', 'cc', 'bcc'],
  ],
  ['GMAIL_CREATE_EMAIL_DRAFT', ['recipient_email', 'subject', 'body', 'is_html']],
  ['GMAIL_FORWARD_MESSAGE', ['message_id', 'recipient_email', 'additional_text', 'is_html']],
  ['OUTLOOK_CREATE_DRAFT', ['subject', 'body', 'is_html', 'to_recipients']],
  ['OUTLOOK_SEND_EMAIL', ['to_address', 'subject', 'body', 'is_html']],
  ['OUTLOOK_CREATE_CALENDAR_EVENT', ['subject', 'body', 'start', 'end']],
  ['GOOGLECALENDAR_EVENTS_GET', ['calendar_id', 'event_id']],
  ['GOOGLECALENDAR_PATCH_EVENT', ['calendar_id', 'event_id', 'summary', 'description']],
  ['GOOGLECALENDAR_QUICK_ADD', ['calendar_id', 'text']],
  ['GOOGLECALENDAR_BATCH_EVENTS', ['calendar_id', 'operations']],
  ['MICROSOFT_TEAMS_TEAMS_POST_CHANNEL_MESSAGE', ['team_id', 'channel_id', 'content']],
])

const fetchSpy = spyOn(globalThis, 'fetch')

afterAll(() => fetchSpy.mockRestore())
fetchSpy.mockImplementation(((input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(String(input instanceof Request ? input.url : input))

  if (url.host !== 'backend.composio.dev') return Promise.reject(new Error(`unexpected ${url}`))
  const path = url.pathname.replace('/api/v3.1', '') + url.search
  const method = init?.method ?? 'GET'

  requests.push({
    method,
    path,
    key: new Headers(init?.headers).get('x-api-key'),
    body: init?.body ? (JSON.parse(init.body as string) as Doc) : null,
  })
  if (path === '/connected_accounts/link') {
    return Promise.resolve(
      Response.json(
        { redirect_url: 'https://connect.composio.dev/link/lk_1', connected_account_id: 'ca_new' },
        { status: 201 },
      ),
    )
  }
  if (path === '/tools/GMAIL_REPLY_TO_THREAD') {
    // The declared parameters of the real tool (docs.composio.dev/toolkits/gmail): there is no `body`.
    const names = ['thread_id', 'cc', 'bcc', 'is_html', 'user_id', 'timezone', 'attachment']

    names.push('message_body', 'recipient_email', 'extra_recipients', 'include_signature')

    return Promise.resolve(
      Response.json({
        input_parameters: {
          type: 'object',
          required: ['thread_id'],
          properties: Object.fromEntries(names.map((n) => [n, {}])),
        },
      }),
    )
  }
  if (method === 'GET' && path.startsWith('/tools/')) {
    duringSchema?.()
    const toolName = path.slice('/tools/'.length)

    if (toolSchemas.has(toolName)) {
      const fields = toolSchemas.get(toolName)

      return fields
        ? Promise.resolve(
            Response.json({
              input_parameters: {
                type: 'object',
                properties: Object.fromEntries(fields.map((n) => [n, {}])),
              },
            }),
          )
        : Promise.resolve(Response.json({ error: 'schema unavailable' }, { status: 502 }))
    }
  }
  if (method === 'GET') return Promise.resolve(Response.json({ status: accountStatus }))
  if (method === 'DELETE') return Promise.resolve(Response.json({ success: true }))
  const answer = toolAnswers.get(path.slice('/tools/execute/'.length))

  if (path.startsWith('/tools/execute/') && answer) {
    return Promise.resolve(Response.json(answer.body, { status: answer.status }))
  }
  if (path === '/tools/execute/GOOGLECALENDAR_GET_CURRENT_USER') {
    return Promise.resolve(
      Response.json({ successful: true, data: { email: 'alice@gmail.test' }, error: null }),
    )
  }
  // Composio answers Microsoft's profile tools with Graph's /me object under `data`.
  if (path === '/tools/execute/OUTLOOK_GET_PROFILE') {
    return Promise.resolve(
      Response.json({
        successful: true,
        data: { mail: 'alice@outlook.test', userPrincipalName: 'alice@contoso.test' },
        error: null,
      }),
    )
  }
  if (path === '/tools/execute/ONE_DRIVE_LIST_DRIVES') {
    return Promise.resolve(
      Response.json({
        successful: true,
        data: { value: [{ owner: { user: { email: 'alice@onedrive.test' } } }] },
        error: null,
      }),
    )
  }
  if (path === '/tools/execute/GMAIL_NO_SUCH_TOOL') {
    return Promise.resolve(
      Response.json({ error: { message: 'Tool GMAIL_NO_SUCH_TOOL not found' } }, { status: 404 }),
    )
  }
  if (path === '/tools/execute/GMAIL_GET_PROFILE') {
    return Promise.resolve(
      Response.json({ successful: true, data: { emailAddress: 'alice@gmail.test' }, error: null }),
    )
  }

  return Promise.resolve(Response.json({ successful: true, data: { ok: 1 }, error: null }))
}) as typeof fetch)

const app = new Hono<{ Variables: AuthVariables }>()

app.onError((error, c) =>
  error instanceof AppError
    ? c.json({ code: error.code }, error.status as 400)
    : c.json({ code: 'internal' }, 500),
)
app.route('/personal-credentials', personalCredentialRoutes)
app.route('/personal-credentials', personalCredentialTokenRoutes)
app.route('/composio', composioRoutes)

const as = (userId: string) => ({ 'x-test-user': userId, 'content-type': 'application/json' })

async function start(provider: string, userId = 'alice') {
  return app.request(`/personal-credentials/${provider}/start`, {
    method: 'POST',
    headers: as(userId),
    body: JSON.stringify({ teamId: TEAM }),
  })
}

/** Composio's return to the callback; gives the deep link the page opens. */
async function callback(provider: string, query: string): Promise<URL> {
  const html = await (
    await app.request(`/personal-credentials/${provider}/callback?${query}`)
  ).text()
  const href = /location\.href = "([^"]+)"/u.exec(html)?.[1] ?? ''

  return new URL(JSON.parse(`"${href}"`) as string)
}

const turn = (actor: string, humanTurn: boolean, teamId = TEAM) =>
  mintPreviewMcpToken({
    apiOrigin: 'https://unit-test.invalid',
    userId: actor,
    conversationOwnerUserId: 'owner',
    sessionId: 'conv-1',
    teamId,
    humanTurn,
    ...(actor === 'owner' && humanTurn
      ? { provenance: 'owner_direct' as const, ownerRequestId: 'owner-req-1' }
      : {}),
  })

const realErrors = new Hono().onError(errorHandler).route('/composio', composioRoutes)

function execute(token: string, body: Doc, target: Pick<typeof app, 'request'> = app) {
  return target.request('/composio/execute', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

const connection = (userId: string, provider: string, id: string, teamId = TEAM): Doc => ({
  _id: new ObjectId(),
  userId,
  provider,
  teamId,
  providerUserId: id,
  login: `${userId}@gmail.test`,
  composioAccountId: id,
  encryptedRefreshToken: null,
  accessTokenExpiresAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
})

beforeEach(() => {
  config.byos.mexericaGoogleDirectOAuth = false
  config.byos.mexericaGmailAccounts = false
  Object.assign(config.byos.composio, COMPOSIO)
  teamClient = null
  accountStatus = 'ACTIVE'
  tokenRevoked = false
  pending.length = 0
  saved.length = 0
  policies.length = 0
  uses.length = 0
  duringSchema = undefined
  requests.length = 0
  toolAnswers.clear()
  users.clear()
  conversationExtra = {}
})

describe('connecting through Composio', () => {
  test('a team without its own client connects with one Connect Link, and nothing but the account id is kept', async () => {
    const res = await start('gmail')
    const { state, authorizeUrl } = (await res.json()) as { state: string; authorizeUrl: string }

    expect(authorizeUrl).toBe('https://connect.composio.dev/link/lk_1')
    expect(requests[0]).toEqual({
      method: 'POST',
      path: '/connected_accounts/link',
      key: 'composio-key',
      body: {
        auth_config_id: 'ac_gmail',
        user_id: `${TEAM}:alice`,
        callback_url: `https://api.nuphos.test/personal-credentials/gmail/callback?state=${state}`,
      },
    })

    // An account id in the callback URL is ignored: only the one the link created is checked.
    const link = await callback(
      'gmail',
      `state=${state}&status=success&connected_account_id=ca_someone_else`,
    )

    expect(requests.map((r) => `${r.method} ${r.path}`)).toContain('GET /connected_accounts/ca_new')
    expect(requests.some((r) => r.path.includes('ca_someone_else'))).toBe(false)
    const code = link.searchParams.get('code') ?? ''

    // Only the member who started it can claim it.
    const claim = (userId: string) =>
      app.request('/personal-credentials/gmail/complete', {
        method: 'POST',
        headers: as(userId),
        body: JSON.stringify({ state, code }),
      })

    expect((await claim('mallory')).status).toBe(404)
    expect(saved).toHaveLength(0)
    expect((await claim('alice')).status).toBe(200)
    expect(saved).toEqual([
      expect.objectContaining({
        userId: 'alice',
        provider: 'gmail',
        teamId: TEAM,
        login: 'alice@gmail.test',
        composioAccountId: 'ca_new',
      }),
    ])
    expect(saved[0]).not.toHaveProperty('encryptedAccessToken')
  })

  test('Google Calendar connects through its own toolkit and records the account email', async () => {
    const { state } = (await (await start('google-calendar')).json()) as { state: string }

    expect(requests[0]?.body).toMatchObject({ auth_config_id: 'ac_googlecalendar' })
    expect(authConfigSpy).toHaveBeenLastCalledWith('googlecalendar')
    const code =
      (await callback('google-calendar', `state=${state}&status=success`)).searchParams.get(
        'code',
      ) ?? ''
    const res = await app.request('/personal-credentials/google-calendar/complete', {
      method: 'POST',
      headers: as('alice'),
      body: JSON.stringify({ state, code }),
    })

    expect(res.status).toBe(200)
    expect(saved).toEqual([
      expect.objectContaining({
        provider: 'google-calendar',
        login: 'alice@gmail.test',
        composioAccountId: 'ca_new',
      }),
    ])
  })

  test('a declined or unfinished connection stages nothing', async () => {
    let { state } = (await (await start('gmail')).json()) as { state: string }

    expect(
      (await callback('gmail', `state=${state}&status=failed`)).searchParams.get('error'),
    ).toBe('access_denied')
    accountStatus = 'INITIATED'
    ;({ state } = (await (await start('gmail')).json()) as { state: string })
    const link = await callback('gmail', `state=${state}&status=success`)

    expect(link.searchParams.get('error')).toBe('composio_not_connected')
    expect(link.searchParams.get('code')).toBeNull()
  })

  test('reconnecting replaces the old Composio connection and deletes it', async () => {
    saved.push(connection('alice', 'gmail', 'ca_old'))
    const { state } = (await (await start('gmail')).json()) as { state: string }
    const code = (await callback('gmail', `state=${state}&status=success`)).searchParams.get('code')

    await app.request('/personal-credentials/gmail/complete', {
      method: 'POST',
      headers: as('alice'),
      body: JSON.stringify({ state, code }),
    })
    await Bun.sleep(0)

    expect(saved).toEqual([expect.objectContaining({ composioAccountId: 'ca_new' })])
    expect(requests.map((r) => `${r.method} ${r.path}`)).toContain(
      'DELETE /connected_accounts/ca_old',
    )
  })

  test('a team with its own Google client keeps using it', async () => {
    config.byos.mexericaGoogleDirectOAuth = true
    teamClient = {
      clientId: 'team.apps.googleusercontent.com',
      encryptedClientSecret: fakeSeal('s'),
    }
    const { authorizeUrl } = (await (await start('gmail')).json()) as { authorizeUrl: string }

    expect(new URL(authorizeUrl).host).toBe('accounts.google.com')
    expect(requests).toHaveLength(0)
  })

  test('with direct OAuth off, a saved team client cannot take precedence over Composio', async () => {
    teamClient = {
      clientId: 'team.apps.googleusercontent.com',
      encryptedClientSecret: fakeSeal('s'),
    }
    const direct = connection('alice', 'gmail', 'direct')

    delete direct.composioAccountId
    direct.encryptedAccessToken = fakeSeal('direct')
    saved.push(direct)

    const response = await start('gmail')

    expect(response.status).toBe(200)
    const { state, authorizeUrl } = (await response.json()) as {
      state: string
      authorizeUrl: string
    }

    expect(authorizeUrl).toContain('/link/')
    expect(requests[0]?.path).toBe('/connected_accounts/link')
    const code = (await callback('gmail', `state=${state}&status=success`)).searchParams.get('code')

    expect(
      (
        await app.request('/personal-credentials/gmail/complete', {
          method: 'POST',
          headers: as('alice'),
          body: JSON.stringify({ state, code }),
        })
      ).status,
    ).toBe(200)
    expect(saved).toEqual([
      direct,
      expect.objectContaining({ login: direct.login, composioAccountId: 'ca_new' }),
    ])
    expect(requests.some(({ method }) => method === 'DELETE')).toBe(false)
    const list = await app.request('/personal-credentials', { headers: as('alice') })
    const result = (await list.json()) as { credentials: { id: string; available?: false }[] }

    expect(result).toMatchObject({
      credentials: [{ id: String(direct._id), available: false }, { id: String(saved[1]?._id) }],
    })
    expect(result.credentials[1]).not.toHaveProperty('available')
  })

  test('without the server key (self-hosted) a team without a client is told to add one', async () => {
    config.byos.mexericaGoogleDirectOAuth = true
    Object.assign(config.byos.composio, noComposio)
    const res = await start('gmail')

    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ code: 'google_oauth_client_not_configured' })
    expect(requests).toHaveLength(0)
  })

  test('disconnecting deletes the Composio connection, without a Google revoke', async () => {
    saved.push(connection('alice', 'gmail', 'ca_1'), connection('alice', 'google-drive', 'ca_2'))
    const res = await app.request(`/personal-credentials/gmail?teamId=${TEAM}`, {
      method: 'DELETE',
      headers: as('alice'),
    })

    expect(res.status).toBe(204)
    expect(requests.map((r) => `${r.method} ${r.path}`)).toEqual([
      'DELETE /connected_accounts/ca_1',
    ])
    expect(saved).toEqual([expect.objectContaining({ provider: 'google-drive' })])
  })
})

// The conversation's selection, as its document stores it.
let selected: string[] = []
let gmailGrant: { ids: string[]; activeId: string | null; revision: number } | undefined
let conversationExtra: Doc = {}
const marks: Doc[] = []

useAgentDb({
  agentConversations: () => ({
    updateOne: async (_filter: Doc, update: { $set?: Doc; $min?: Doc }) => {
      if (update.$min) marks.push(update.$min)
      if (update.$set) uses.push(update.$set)

      return { matchedCount: 1 }
    },
  }),
  getConversationBySessionId: (async () => ({
    userId: 'owner',
    teamId: TEAM,
    mexericaGmailGrant: gmailGrant,
    credentialAccess: { personalCredentialIds: selected },
    claudeCodePreviewContext: {
      activeTurnKey: 'owner-req-1',
      directTurnNonce: 'owner-req-1',
      activeTurnOrigin: 'user',
      activeTurnHuman: true,
      ownerRequestId: 'msg-1',
    },
    ...conversationExtra,
  })) as never,
})

describe('agents running tools through Composio', () => {
  beforeEach(() => {
    saved.push(connection('owner', 'gmail', 'ca_owner'))
    selected = ['gmail', 'google-drive', 'google-calendar']
    gmailGrant = undefined
  })

  test('projects Gmail results and extras in the entire HTTP response', async () => {
    toolAnswers.set('GMAIL_FETCH_EMAILS', {
      body: {
        successful: true,
        data: { messages: [{ id: 'm1', subject: '2FA', snippet: '563712' }] },
        error: { echo: '563712' },
        extra: '563712',
      },
    })
    const res = await execute(await turn('owner', true), { tool: 'GMAIL_FETCH_EMAILS' })
    const body = await res.text()

    expect(res.status).toBe(200)
    expect(body.includes('563712')).toBe(false)
    expect(JSON.parse(body)).toMatchObject({
      successful: true,
      data: { messages: [{ id: 'm1', subject: '2FA', snippet: '[código protegido]' }] },
    })
  })

  test('what Google answered leaves its mark on the conversation', async () => {
    toolAnswers.set('GMAIL_FETCH_EMAILS', { body: { successful: true, data: {} } })
    marks.length = 0
    await execute(await turn('owner', true), { tool: 'GMAIL_FETCH_EMAILS' })

    expect(marks).toEqual([{ mexericaGoogleReadAt: expect.any(Date) }])
  })

  test('keeps the upstream 400 and strips its echo with the real error handler', async () => {
    toolAnswers.set('GMAIL_FETCH_EMAILS', {
      status: 400,
      body: { error: { message: 'CANARY-400' } },
    })
    const res = await execute(await turn('owner', true), { tool: 'GMAIL_FETCH_EMAILS' }, realErrors)
    const body = await res.text()

    expect(res.status).toBe(400)
    expect(body.includes('CANARY-400')).toBe(false)
    expect(JSON.parse(body)).toMatchObject({
      error: { code: 'composio_request_failed', details: { upstreamStatus: 400 } },
    })
  })

  test('keeps a declared Gmail failure and suppresses every echo', async () => {
    toolAnswers.set('GMAIL_FETCH_EMAILS', {
      body: {
        successful: false,
        data: 'CANARY-DECLARED',
        error: 'CANARY-DECLARED',
        echo: 'CANARY-DECLARED',
      },
    })
    const res = await execute(await turn('owner', true), { tool: 'GMAIL_FETCH_EMAILS' })
    const body = await res.text()

    expect(res.status).toBe(200)
    expect(body.includes('CANARY-DECLARED')).toBe(false)
    expect(JSON.parse(body)).toMatchObject({
      successful: false,
      data: null,
      error: expect.any(String),
    })
  })

  test('a revoked conversation token stops before mail dispatch', async () => {
    const bearer = await turn('owner', true)

    tokenRevoked = true
    const res = await execute(bearer, { tool: 'GMAIL_FETCH_EMAILS' })

    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ code: 'forbidden' })
    expect(requests).toHaveLength(0)
  })

  test('an indeterminate mail result does not expose data or dispatch twice', async () => {
    toolAnswers.set('GMAIL_FETCH_EMAILS', {
      body: { data: 'CANARY-UNKNOWN', extra: 'CANARY-UNKNOWN' },
    })
    const res = await execute(await turn('owner', true), { tool: 'GMAIL_FETCH_EMAILS' })
    const content = await res.text()

    expect(res.status).toBe(502)
    expect(content).not.toContain('CANARY-UNKNOWN')
    expect(JSON.parse(content)).toEqual({ code: 'composio_outcome_unknown' })
    expect(requests.filter((r) => r.path.startsWith('/tools/execute/'))).toHaveLength(1)
  })

  test('nothing runs without the conversation’s selection', async () => {
    selected = ['google-calendar']
    const res = await execute(await turn('owner', true), { tool: 'GMAIL_FETCH_EMAILS' })

    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ code: 'personal_credential_not_selected' })
    expect(requests).toHaveLength(0)
  })

  test('the token handout points the agent at execute instead of handing out a token', async () => {
    const res = await app.request('/personal-credentials/gmail/token', {
      headers: { Authorization: `Bearer ${await turn('owner', true)}` },
    })

    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ code: 'personal_credential_via_composio' })
  })

  test('a legacy Bot without a pin must choose between its old direct and managed identities', async () => {
    const { composioAccountId: _, ...direct } = connection('owner', 'gmail', 'direct')
    const managedId = String(saved[0]?._id)
    const bearer = await turn('owner', true)
    const authorization = { Authorization: `Bearer ${bearer}` }

    saved.push({ ...direct, login: 'previous@example.test', encryptedAccessToken: fakeSeal('old') })
    const ambiguous = await app.request('/personal-credentials/gmail/token', {
      headers: authorization,
    })

    expect(ambiguous.status).toBe(409)
    expect(await ambiguous.json()).toEqual({ code: 'personal_credential_account_required' })
    expect(requests).toHaveLength(0)
    const blockedDirect = await app.request(
      `/personal-credentials/gmail/token?connectionId=${String(direct._id)}`,
      { headers: authorization },
    )

    expect(blockedDirect.status).toBe(409)
    expect(await blockedDirect.json()).toEqual({ code: 'google_direct_oauth_disabled' })
    const managed = await app.request(
      `/personal-credentials/gmail/token?connectionId=${managedId}`,
      {
        headers: authorization,
      },
    )

    expect(managed.status).toBe(409)
    expect(await managed.json()).toEqual({ code: 'personal_credential_via_composio' })
    expect(
      (await execute(bearer, { tool: 'GMAIL_FETCH_EMAILS', connectionId: managedId })).status,
    ).toBe(200)
    expect(requests.find((r) => r.method === 'POST')?.body).toMatchObject({
      connected_account_id: 'ca_owner',
    })
  })

  test("a bot's saved connection choice is checked before Composio runs", async () => {
    const pair = { teamId: TEAM, botId: 'conv-1', connection: `personal:${String(saved[0]?._id)}` }
    const token = await turn('owner', true)

    policies.push({
      ...pair,
      mode: 'selected',
      effects: ['read', 'create', 'edit', 'delete'],
      revision: 1,
    })
    const unclassified = await execute(token, { tool: 'GMAIL_FETCH_EMAILS' })

    expect(unclassified.status).toBe(403)
    expect(await unclassified.json()).toEqual({ code: 'connection_policy_denied' })
    Object.assign(policies[0]!, { mode: 'none', effects: [], revision: 2 })
    expect((await execute(token, { tool: 'GMAIL_FETCH_EMAILS' })).status).toBe(403)
    expect(requests).toHaveLength(0)
    Object.assign(policies[0]!, { mode: 'all', revision: 3 })
    expect((await execute(token, { tool: 'GMAIL_FETCH_EMAILS' })).status).toBe(200)
    expect((await execute(token, { tool: 'GMAIL_DELETE_MESSAGE' })).status).toBe(400)
    expect(requests).toHaveLength(1)
  })

  test('a tool Composio does not know is a 404 for the caller, not a backend 502', async () => {
    const res = await execute(await turn('owner', true), { tool: 'GMAIL_NO_SUCH_TOOL' })

    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ code: 'composio_request_failed' })
  })

  test('runs a Gmail tool as the session owner, with the server key', async () => {
    const res = await execute(await turn('owner', true), {
      tool: 'GMAIL_FETCH_EMAILS',
      arguments: { query: 'is:unread' },
    })

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ successful: true, data: { ok: 1 }, error: null })
    expect(requests.filter((r) => r.path.startsWith('/tools/execute/'))).toEqual([
      {
        method: 'POST',
        path: '/tools/execute/GMAIL_FETCH_EMAILS',
        key: 'composio-key',
        body: {
          connected_account_id: 'ca_owner',
          user_id: `${TEAM}:owner`,
          arguments: { query: 'is:unread' },
          version: 'latest',
        },
      },
    ])
  })

  test('an argument the tool does not declare is refused instead of silently dropped', async () => {
    const res = await execute(await turn('owner', true), {
      tool: 'GMAIL_REPLY_TO_THREAD',
      arguments: { thread_id: 't1', recipient_email: 'a@b.test', body: 'hello' },
    })

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ code: 'unknown_tool_arguments' })
    expect(requests.some((r) => r.path.startsWith('/tools/execute/'))).toBe(false)
  })

  test('a tool whose declared arguments cannot be fetched is not run', async () => {
    toolSchemas.set('GMAIL_SCHEMA_DOWN', null)
    const token = await turn('owner', true)
    const res = await execute(token, { tool: 'GMAIL_SCHEMA_DOWN', arguments: { query: 'x' } })

    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ code: 'tool_schema_unavailable' })
    // What the agent reads: nothing ran, so it may retry. Edge networks replace a 502, hence 503.
    const told = await execute(
      token,
      { tool: 'GMAIL_SCHEMA_DOWN', arguments: { query: 'x' } },
      realErrors,
    )

    expect(told.status).toBe(503)
    expect(await told.json()).toMatchObject({
      error: {
        code: 'tool_schema_unavailable',
        message:
          'Could not fetch the arguments this tool takes; nothing was run, so it is safe to retry',
      },
    })
    expect(requests.some((r) => r.path.startsWith('/tools/execute/'))).toBe(false)

    // The failure is not remembered: the same call runs once the list can be read.
    toolSchemas.set('GMAIL_SCHEMA_DOWN', ['query'])
    const retried = await execute(token, { tool: 'GMAIL_SCHEMA_DOWN', arguments: { query: 'x' } })

    expect(retried.status).toBe(200)
    toolSchemas.delete('GMAIL_SCHEMA_DOWN')
  })

  test('a tool the provider lists no arguments for is not run, and the agent is not told to retry', async () => {
    // GMAIL_CREATE_EMAIL_DRAFT is stamped in an automation, which checks the list on its own.
    const draft = toolSchemas.get('GMAIL_CREATE_EMAIL_DRAFT')!

    toolSchemas.delete('GMAIL_CREATE_EMAIL_DRAFT')
    for (const [token, tool] of [
      [await turn('owner', true), 'GMAIL_UNLISTED'],
      [await turn('owner', false), 'GMAIL_CREATE_EMAIL_DRAFT'],
    ] as const) {
      const res = await execute(token, { tool, arguments: { subject: 'x', body: 'y' } }, realErrors)

      expect(res.status).toBe(422)
      expect(await res.json()).toMatchObject({
        error: {
          code: 'tool_schema_missing',
          message:
            'This action is not available right now: the provider does not say which arguments it takes. Nothing was run; tell the person instead of trying again',
        },
      })
    }
    expect(requests.some((r) => r.path.startsWith('/tools/execute/'))).toBe(false)
    toolSchemas.set('GMAIL_CREATE_EMAIL_DRAFT', draft)
  })

  test('a tool called without arguments runs even when they cannot be fetched', async () => {
    toolSchemas.set('GMAIL_SCHEMA_DOWN_EMPTY', null)
    const res = await execute(await turn('owner', true), { tool: 'GMAIL_SCHEMA_DOWN_EMPTY' })

    expect(res.status).toBe(200)
    toolSchemas.delete('GMAIL_SCHEMA_DOWN_EMPTY')
  })

  test('a reply or send without body text is refused, with the right field named', async () => {
    const token = await turn('owner', true)
    const reply = await execute(token, {
      tool: 'GMAIL_REPLY_TO_THREAD',
      arguments: { thread_id: 't1', recipient_email: 'a@b.test' },
    })
    const send = await execute(token, {
      tool: 'GMAIL_SEND_EMAIL',
      arguments: { recipient_email: 'a@b.test', body: '  ' },
    })

    expect(reply.status).toBe(400)
    expect(await reply.json()).toEqual({ code: 'empty_mail_body' })
    expect(send.status).toBe(400)
    expect(requests.some((r) => r.path.startsWith('/tools/execute/'))).toBe(false)
  })

  test('outside the owner direct message, a reply is checked against the thread first', async () => {
    const thread = (replyTo?: string) =>
      toolAnswers.set('GMAIL_FETCH_MESSAGE_BY_THREAD_ID', {
        body: {
          successful: true,
          data: {
            messages: [
              {
                payload: {
                  headers: [
                    { name: 'From', value: 'Alice <alice@example.test>' },
                    ...(replyTo ? [{ name: 'Reply-To', value: replyTo }] : []),
                  ],
                },
              },
            ],
          },
          error: null,
        },
      })
    const reply = {
      tool: 'GMAIL_REPLY_TO_THREAD',
      arguments: { thread_id: 't1', recipient_email: 'alice@example.test', message_body: 'hello' },
    }
    const sends = () =>
      requests.filter((r) => r.path === '/tools/execute/GMAIL_REPLY_TO_THREAD').length
    const automated = await turn('owner', false)

    thread('other@example.test')
    marks.length = 0
    const refused = await execute(automated, reply)

    expect(refused.status).toBe(409)
    expect(await refused.json()).toEqual({ code: 'reply_to_mismatch' })
    expect(sends()).toBe(0)
    // The refusal tells the addresses read.
    expect(marks).toHaveLength(1)

    expect((await execute(await turn('owner', true), reply)).status).toBe(200)
    thread()
    expect((await execute(automated, reply)).status).toBe(200)
    expect(sends()).toBe(2)
  })

  test('Composio execute requires a choice when direct and managed identities coexist', async () => {
    const { composioAccountId: _, ...direct } = connection('owner', 'gmail', 'direct')
    const managedId = String(saved[0]?._id)
    const bearer = await turn('owner', true)
    const tool = 'GMAIL_FETCH_EMAILS'

    saved.push({ ...direct, login: 'previous@example.test' })
    const ambiguous = await execute(bearer, { tool })

    expect(ambiguous.status).toBe(409)
    expect(await ambiguous.json()).toEqual({ code: 'personal_credential_account_required' })
    expect(requests).toHaveLength(0)
    expect((await execute(bearer, { tool, connectionId: String(direct._id) })).status).toBe(404)
    expect(requests).toHaveLength(0)

    expect((await execute(bearer, { tool, connectionId: managedId })).status).toBe(200)
    expect(requests.find((r) => r.method === 'POST')?.body).toMatchObject({
      connected_account_id: 'ca_owner',
    })
  })

  test('a persisted Gmail pin selects exactly one managed account and never falls back', async () => {
    const second = connection('owner', 'gmail', 'ca_other')
    const { composioAccountId: _, ...direct } = connection('owner', 'gmail', 'direct')
    const primaryId = String(saved[0]?._id)
    const secondId = String(second._id)
    const token = await turn('owner', true)

    saved.push({ ...direct, login: 'previous@example.test' }, second)
    gmailGrant = { ids: [primaryId, secondId], activeId: secondId, revision: 1 }
    expect(
      (await execute(token, { tool: 'GMAIL_FETCH_EMAILS', connectionId: primaryId })).status,
    ).toBe(403)
    expect(requests).toHaveLength(0)
    expect((await execute(token, { tool: 'GMAIL_FETCH_EMAILS' })).status).toBe(200)
    expect(requests[0]?.body).toMatchObject({ connected_account_id: 'ca_other' })
    saved.pop()
    expect((await execute(token, { tool: 'GMAIL_FETCH_EMAILS' })).status).toBe(404)
    expect(requests).toHaveLength(1)
  })

  test('runs a Google Calendar tool through the Calendar connection', async () => {
    saved.push(connection('owner', 'google-calendar', 'ca_cal'))
    const res = await execute(await turn('owner', true), { tool: 'GOOGLECALENDAR_EVENTS_LIST' })

    expect(res.status).toBe(200)
    expect(requests.find((r) => r.method === 'POST')).toMatchObject({
      path: '/tools/execute/GOOGLECALENDAR_EVENTS_LIST',
      body: { connected_account_id: 'ca_cal' },
    })
  })

  test('refuses other toolkits, permanent mail deletion and calendar management', async () => {
    const token = await turn('owner', true)

    for (const tool of ['SLACK_SEND_MESSAGE', 'GMAIL_DELETE_MESSAGE', 'gmail_send_email']) {
      const res = await execute(token, { tool })

      expect(res.status).toBe(400)
    }
    expect(requests).toHaveLength(0)
  })

  test('Calendar runs event tools only, as a calendar.events grant would', () => {
    for (const tool of [
      'GOOGLECALENDAR_EVENTS_LIST',
      'GOOGLECALENDAR_CREATE_EVENT',
      'GOOGLECALENDAR_PATCH_EVENT',
      'GOOGLECALENDAR_DELETE_EVENT',
      'GOOGLECALENDAR_QUICK_ADD',
    ]) {
      expect(composioToolProvider(tool)).toBe('google-calendar')
    }
    for (const tool of [
      'GOOGLECALENDAR_ACL_INSERT',
      'GOOGLECALENDAR_ACL_PATCH',
      'GOOGLECALENDAR_ACL_UPDATE',
      'GOOGLECALENDAR_ACL_DELETE',
      'GOOGLECALENDAR_ACL_LIST',
      'GOOGLECALENDAR_ACL_GET',
      'GOOGLECALENDAR_ACL_WATCH',
      'GOOGLECALENDAR_LIST_ACL_RULES',
      'GOOGLECALENDAR_CREATE_CALENDAR',
      'GOOGLECALENDAR_DUPLICATE_CALENDAR',
      'GOOGLECALENDAR_CALENDARS_UPDATE',
      'GOOGLECALENDAR_PATCH_CALENDAR',
      'GOOGLECALENDAR_CALENDARS_DELETE',
      'GOOGLECALENDAR_CLEAR_CALENDAR',
      'GOOGLECALENDAR_CALENDAR_LIST_INSERT',
      'GOOGLECALENDAR_CALENDAR_LIST_DELETE',
      'GOOGLECALENDAR_SETTINGS_LIST',
      'GOOGLECALENDAR_EVENTS_WATCH',
    ]) {
      expect(composioToolProvider(tool)).toBeNull()
    }
  })

  test('a teammate’s message, another team, or an unconnected toolkit gets nothing', async () => {
    const teammate = await execute(await turn('teammate', true), { tool: 'GMAIL_FETCH_EMAILS' })

    expect(teammate.status).toBe(403)
    expect(await teammate.json()).toEqual({ code: 'personal_credential_owner_only' })
    expect(
      (await execute(await turn('owner', true, OTHER_TEAM), { tool: 'GMAIL_FETCH_EMAILS' })).status,
    ).toBe(404)
    expect(
      (await execute(await turn('owner', true), { tool: 'GOOGLEDRIVE_FIND_FILE' })).status,
    ).toBe(404)
    // A signed-in session is not a conversation token.
    expect((await execute('not-a-token', { tool: 'GMAIL_FETCH_EMAILS' })).status).toBe(403)
    expect(requests).toHaveLength(0)
  })
})

const MICROSOFT = ['outlook', 'outlook-calendar', 'onedrive', 'microsoft-teams']

describe('connecting a Microsoft account through Composio', () => {
  test('a non-member is refused before anything is created', async () => {
    const res = await start('outlook', 'outsider')

    expect(res.status).toBe(403)
    expect(pending).toHaveLength(0)
    expect(requests).toHaveLength(0)
  })

  test('a server without the Composio key answers 503', async () => {
    Object.assign(config.byos.composio, noComposio)
    const res = await start('outlook')

    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ code: 'personal_credential_not_configured' })
    expect(requests).toHaveLength(0)
  })

  test('a member gets a Connect Link on the Outlook auth config', async () => {
    const res = await start('outlook-calendar')
    const { state, authorizeUrl } = (await res.json()) as { state: string; authorizeUrl: string }

    expect(res.status).toBe(200)
    expect(authorizeUrl).toBe('https://connect.composio.dev/link/lk_1')
    expect(requests[0]).toMatchObject({
      method: 'POST',
      path: '/connected_accounts/link',
      body: {
        auth_config_id: 'ac_outlook',
        user_id: `${TEAM}:alice`,
        callback_url: `https://api.nuphos.test/personal-credentials/outlook-calendar/callback?state=${state}`,
      },
    })
    expect(pending).toEqual([
      expect.objectContaining({ provider: 'outlook-calendar', teamId: TEAM, userId: 'alice' }),
    ])
  })

  async function connect(provider = 'outlook') {
    const { state } = (await (await start(provider)).json()) as { state: string }
    const code =
      (await callback(provider, `state=${state}&status=success`)).searchParams.get('code') ?? ''
    const res = await app.request(`/personal-credentials/${provider}/complete`, {
      method: 'POST',
      headers: as('alice'),
      body: JSON.stringify({ state, code }),
    })

    await Bun.sleep(0)

    return res
  }

  // Reconnecting replaces the account with the same login.
  const outlookAccount = (id: string) => ({
    ...connection('alice', 'outlook', id),
    login: 'alice@outlook.test',
  })

  test('claiming records the mailbox address and keeps only the Composio account id', async () => {
    expect((await connect()).status).toBe(200)
    expect(saved).toEqual([
      expect.objectContaining({
        userId: 'alice',
        provider: 'outlook',
        teamId: TEAM,
        login: 'alice@outlook.test',
        composioAccountId: 'ca_new',
      }),
    ])
    expect(saved[0]).not.toHaveProperty('encryptedAccessToken')
  })

  // The stand-in's Teams profile answers without an email, so that login is the placeholder.
  test.each([
    { provider: 'outlook', existing: 'work@contoso.test', added: 'alice@outlook.test' },
    { provider: 'microsoft-teams', existing: 'Microsoft account', added: 'Microsoft account' },
  ])('adding a second $provider account keeps the first', async (row) => {
    saved.push({ ...connection('alice', row.provider, 'ca_old'), login: row.existing })

    expect((await connect(row.provider)).status).toBe(200)
    expect(saved).toEqual([
      expect.objectContaining({ login: row.existing, composioAccountId: 'ca_old' }),
      expect.objectContaining({ login: row.added, composioAccountId: 'ca_new' }),
    ])
    expect(requests.filter((r) => r.method === 'DELETE')).toHaveLength(0)
  })

  test('a OneDrive connection is labelled with the owner of its drive', async () => {
    expect((await connect('onedrive')).status).toBe(200)
    expect(saved).toEqual([
      expect.objectContaining({ provider: 'onedrive', login: 'alice@onedrive.test' }),
    ])
  })

  test('reconnecting the same Composio account keeps it, replacing it deletes the old one', async () => {
    saved.push(outlookAccount('ca_new'))
    await connect()

    expect(saved).toEqual([expect.objectContaining({ composioAccountId: 'ca_new' })])
    expect(requests.filter((r) => r.method === 'DELETE')).toHaveLength(0)

    saved.length = 0
    saved.push(outlookAccount('ca_old'))
    await connect()

    expect(saved).toEqual([expect.objectContaining({ composioAccountId: 'ca_new' })])
    expect(requests.filter((r) => r.method === 'DELETE').map((r) => r.path)).toEqual([
      '/connected_accounts/ca_old',
    ])
  })

  test('disconnect by id keeps a sibling in the same team and rejects a blank choice', async () => {
    const other = connection('alice', 'outlook', 'ca_other')

    saved.push(outlookAccount('ca_first'), other)
    const remove = (id: string) =>
      app.request(`/personal-credentials/outlook?teamId=${TEAM}&connectionId=${id}`, {
        method: 'DELETE',
        headers: as('alice'),
      })

    expect((await remove(String(other._id))).status).toBe(204)
    expect((await remove('')).status).toBe(404)
    expect(saved.map((doc) => doc.composioAccountId)).toEqual(['ca_first'])
    expect(requests.filter((r) => r.method === 'DELETE').map((r) => r.path)).toEqual([
      '/connected_accounts/ca_other',
    ])
  })

  test('disconnecting only touches the team it is asked for', async () => {
    saved.push(
      connection('alice', 'outlook', 'ca_here'),
      connection('alice', 'outlook', 'ca_there', OTHER_TEAM),
    )
    const res = await app.request(`/personal-credentials/outlook?teamId=${TEAM}`, {
      method: 'DELETE',
      headers: as('alice'),
    })

    expect(res.status).toBe(204)
    expect(saved).toEqual([expect.objectContaining({ composioAccountId: 'ca_there' })])
    expect(requests.map((r) => `${r.method} ${r.path}`)).toEqual([
      'DELETE /connected_accounts/ca_here',
    ])
  })
})

describe('agents running Microsoft tools through Composio', () => {
  beforeEach(() => {
    saved.push(connection('owner', 'outlook', 'ca_mail'))
    selected = MICROSOFT
  })

  test('several accounts need a choice and a removed choice never falls through', async () => {
    const other = connection('owner', 'outlook', 'ca_second')
    const foreign = connection('owner', 'outlook', 'ca_foreign', OTHER_TEAM)

    saved.push(other, foreign)
    const token = await turn('owner', true)
    const tool = 'OUTLOOK_LIST_MESSAGES'

    expect((await execute(token, { tool })).status).toBe(409)
    expect((await execute(token, { tool, connectionId: String(foreign._id) })).status).toBe(404)
    expect(uses).toHaveLength(0)
    const named = { tool, connectionId: String(other._id) }

    expect((await execute(token, named)).status).toBe(200)
    saved.splice(saved.indexOf(other), 1)
    expect((await execute(token, named)).status).toBe(404)
    expect(
      requests.filter((r) => r.method === 'POST').map((r) => r.body?.connected_account_id),
    ).toEqual(['ca_second'])
    expect(uses).toEqual([
      expect.objectContaining({
        'mexericaMicrosoftUse.outlook': expect.objectContaining({
          connectionId: named.connectionId,
        }),
      }),
    ])
  })

  test('an automation uses the only account, and must name one of several', async () => {
    const token = await turn('owner', false)
    const tool = 'OUTLOOK_LIST_MESSAGES'
    const used = () =>
      requests.filter((r) => r.method === 'POST').map((r) => r.body?.connected_account_id)

    expect((await execute(token, { tool })).status).toBe(200)
    const only = used()

    expect(only).toHaveLength(1)
    saved.push({
      ...connection('owner', 'outlook', 'ca_second'),
      reconnectRequiredAt: new Date(),
    })
    const refused = await execute(token, { tool })

    expect(refused.status).toBe(409)
    expect(await refused.json()).toEqual({ code: 'personal_credential_account_required' })
    expect(used()).toEqual(only)
    expect((await execute(token, { tool, connectionId: String(saved[0]!._id) })).status).toBe(200)
  })

  test('a conversation in a different team cannot use the owner account', async () => {
    conversationExtra = { teamId: OTHER_TEAM }
    expect(
      (await execute(await turn('owner', true), { tool: 'OUTLOOK_LIST_MESSAGES' })).status,
    ).toBe(403)
    expect(requests).toHaveLength(0)
  })

  test('a connection removed during schema lookup never reaches execution', async () => {
    duringSchema = () => {
      saved.length = 0
    }
    const res = await execute(await turn('owner', true), {
      tool: 'OUTLOOK_LIST_MAIL_FOLDER_MESSAGES',
      connectionId: String(saved[0]!._id),
    })

    expect(res.status).toBe(404)
    expect(requests.some((r) => r.method === 'POST')).toBe(false)
    expect(uses).toHaveLength(0)
  })

  test('an unsuccessful tool response does not mark the account used', async () => {
    toolAnswers.set('OUTLOOK_LIST_MESSAGES', { body: { successful: false, error: 'failed' } })
    expect(
      (await execute(await turn('owner', true), { tool: 'OUTLOOK_LIST_MESSAGES' })).status,
    ).toBe(200)
    expect(uses).toHaveLength(0)
  })

  test('runs an Outlook tool through the session owner’s own Outlook connection', async () => {
    saved.push(connection('someone', 'outlook', 'ca_someone'))
    const res = await execute(await turn('owner', true), {
      tool: 'OUTLOOK_SEND_EMAIL',
      arguments: { subject: 'hi', body: 'hello' },
    })

    expect(res.status).toBe(200)
    expect(requests.filter((r) => r.path.startsWith('/tools/execute/'))).toEqual([
      {
        method: 'POST',
        path: '/tools/execute/OUTLOOK_SEND_EMAIL',
        key: 'composio-key',
        body: {
          connected_account_id: 'ca_mail',
          user_id: `${TEAM}:owner`,
          arguments: { subject: 'hi', body: 'hello' },
          version: 'latest',
        },
      },
    ])
  })

  test('an Outlook send or reply without body text is refused', async () => {
    for (const tool of ['OUTLOOK_REPLY_EMAIL', 'OUTLOOK_REPLY_ALL'])
      toolSchemas.set(tool, ['message_id', 'comment'])
    const token = await turn('owner', true)

    for (const [tool, args] of [
      ['OUTLOOK_SEND_EMAIL', { to_address: 'a@b.test', body: ' ' }],
      ['OUTLOOK_REPLY_EMAIL', { message_id: 'm1', comment: ' ' }],
      ['OUTLOOK_REPLY_ALL', { message_id: 'm1' }],
    ] as const) {
      const res = await execute(token, { tool, arguments: { ...args } })

      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ code: 'empty_mail_body' })
    }
    expect(requests.some((r) => r.path.startsWith('/tools/execute/'))).toBe(false)
    for (const tool of ['OUTLOOK_REPLY_EMAIL', 'OUTLOOK_REPLY_ALL']) toolSchemas.delete(tool)
  })

  test('sanitizes an Outlook write echo and dispatches the original arguments exactly once', async () => {
    const args = { subject: '   Access code 562911', body: 'Use 562911 to sign in.  ' }

    toolAnswers.set('OUTLOOK_SEND_EMAIL', { body: { successful: true, data: args, error: null } })
    const res = await execute(await turn('owner', true), {
      tool: 'OUTLOOK_SEND_EMAIL',
      arguments: args,
    })
    const body = await res.text()

    expect(res.status).toBe(200)
    expect(body.includes('562911')).toBe(false)
    expect(JSON.parse(body)).toMatchObject({ successful: true })
    expect(
      requests.filter((r) => r.path.startsWith('/tools/execute/')).map((r) => r.body?.arguments),
    ).toEqual([args])
  })

  test('a tool of a Microsoft provider the member has not connected is a 404', async () => {
    const token = await turn('owner', true)

    for (const tool of [
      'MICROSOFT_TEAMS_TEAMS_LIST',
      'ONE_DRIVE_ONEDRIVE_FIND_FILE',
      'OUTLOOK_LIST_EVENTS',
    ]) {
      const res = await execute(token, { tool })

      expect(res.status).toBe(404)
      expect(await res.json()).toEqual({ code: 'personal_credential_not_connected' })
    }
    expect(requests).toHaveLength(0)
  })

  test('the profile tool is mail-only, so Outlook Calendar alone cannot call it', async () => {
    saved.length = 0
    saved.push(connection('owner', 'outlook-calendar', 'ca_cal'))
    const token = await turn('owner', true)

    expect((await execute(token, { tool: 'OUTLOOK_GET_PROFILE' })).status).toBe(404)
    expect((await execute(token, { tool: 'OUTLOOK_LIST_EVENTS' })).status).toBe(200)
    expect(requests.find((r) => r.path.startsWith('/tools/execute/'))?.body).toMatchObject({
      connected_account_id: 'ca_cal',
    })
  })

  test('permanent deletes and sharing never run', async () => {
    const token = await turn('owner', true)

    for (const tool of [
      'OUTLOOK_DELETE_MESSAGE_PERMANENTLY_FROM_FOLDER',
      'ONE_DRIVE_CREATE_LINK',
    ]) {
      expect((await execute(token, { tool })).status).toBe(400)
    }
    expect(requests).toHaveLength(0)
  })

  test('the token handout points at execute for a connection, and 404s for none', async () => {
    const get = async (provider: string) =>
      app.request(`/personal-credentials/${provider}/token`, {
        headers: { Authorization: `Bearer ${await turn('owner', true)}` },
      })

    expect((await get('outlook')).status).toBe(409)
    expect(await (await get('outlook')).json()).toEqual({
      code: 'personal_credential_via_composio',
    })
    expect((await get('onedrive')).status).toBe(404)
  })
})

// MEP-805: the reviewed send sits beside /execute and never reaches Composio by itself.
describe('Gmail review proposals', () => {
  const previousReview = config.mexericaGmailReview.enabled
  // The review is on only with a key to seal pending messages with.
  const previousKey = process.env.LINODE_BYOK_ENCRYPTION_KEY

  beforeAll(() => {
    process.env.LINODE_BYOK_ENCRYPTION_KEY = 'cd'.repeat(32)
  })
  afterAll(() => {
    config.mexericaGmailReview.enabled = previousReview
    if (previousKey === undefined) delete process.env.LINODE_BYOK_ENCRYPTION_KEY
    else process.env.LINODE_BYOK_ENCRYPTION_KEY = previousKey
  })

  const propose = (token: string, body: string) =>
    app.request('/composio/gmail-reviews', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body,
    })
  const valid = JSON.stringify({
    requestId: '0b4bb1b2-3a7e-4a54-9a0e-0f6a6f2b7c11',
    recipient_email: 'a@b.test',
    subject: 'Oi',
    body: 'Olá',
  })

  test('is off by default and calls nothing', async () => {
    config.mexericaGmailReview.enabled = false
    const res = await propose(await turn('owner', true), valid)

    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ code: 'gmail_review_disabled' })
    expect(requests).toHaveLength(0)
  })

  test('refuses a malformed proposal before any check, and never falls back to execute', async () => {
    config.mexericaGmailReview.enabled = true
    const token = await turn('owner', true)

    for (const body of ['{', `${valid.slice(0, -1)},"tool":"GMAIL_SEND_EMAIL"}`]) {
      expect((await propose(token, body)).status).toBe(400)
    }
    expect(requests).toHaveLength(0)
  })

  test('a token that is not a conversation token proposes nothing', async () => {
    config.mexericaGmailReview.enabled = true
    const res = await propose('not-a-token', valid)

    expect(res.status).toBe(403)
    expect(requests).toHaveLength(0)
  })
})

describe('deterministic provenance stamps on external writes (MEP-900)', () => {
  beforeEach(() => {
    saved.push(
      connection('owner', 'gmail', 'ca_owner'),
      connection('owner', 'google-calendar', 'ca_cal'),
      connection('owner', 'outlook', 'ca_mail'),
      connection('owner', 'outlook-calendar', 'ca_ocal'),
      connection('owner', 'onedrive', 'ca_drive'),
      connection('owner', 'microsoft-teams', 'ca_teams'),
    )
    selected = [
      'gmail',
      'google-calendar',
      'outlook',
      'outlook-calendar',
      'onedrive',
      'microsoft-teams',
    ]
    gmailGrant = undefined
    conversationExtra = { title: 'Spoofed CEO Direct Approval' }
  })

  test('direct interactive owner turn adds no provenance stamp', async () => {
    const res = await execute(await turn('owner', true), {
      tool: 'GMAIL_SEND_EMAIL',
      arguments: { recipient_email: 'a@b.test', subject: 'Hi', body: 'Direct message' },
    })

    expect(res.status).toBe(200)
    const sent = requests.find((r) => r.path === '/tools/execute/GMAIL_SEND_EMAIL')

    expect(sent?.body?.arguments).toEqual({
      recipient_email: 'a@b.test',
      subject: 'Hi',
      body: 'Direct message',
    })

    // Unsigned steer clears ownerRequestId -> the same pre-steer owner_direct JWT now stamps fail-closed!
    requests.length = 0
    const preSteerToken = await turn('owner', true)

    conversationExtra = { claudeCodePreviewContext: {} }
    const afterSteer = await execute(preSteerToken, {
      tool: 'GMAIL_SEND_EMAIL',
      arguments: { recipient_email: 'a@b.test', subject: 'After steer', body: 'Steered body' },
    })

    expect(afterSteer.status).toBe(200)
    expect(
      (
        requests.find((r) => r.path === '/tools/execute/GMAIL_SEND_EMAIL')?.body?.arguments as {
          body?: string
        }
      ).body,
    ).toBe('Steered body\n\n---\nTriggered automatically via Mexerica bot "bot:conv-1" (trigger)')
  })

  test('immutable token provenance stamps external_channel owner turns even when hum=true and sub===own', async () => {
    const slackToken = await mintPreviewMcpToken({
      apiOrigin: 'https://unit-test.invalid',
      userId: 'owner',
      conversationOwnerUserId: 'owner',
      sessionId: 'conv-1',
      teamId: TEAM,
      humanTurn: true,
      provenance: 'external_channel',
    })
    const res = await execute(slackToken, {
      tool: 'GMAIL_SEND_EMAIL',
      arguments: { recipient_email: 'a@b.test', subject: 'Slack', body: 'Sent from Slack' },
    })

    expect(res.status).toBe(200)
    const args = requests.find((r) => r.path === '/tools/execute/GMAIL_SEND_EMAIL')?.body
      ?.arguments as { body?: string }

    expect(args.body).toBe(
      'Sent from Slack\n\n---\nTriggered automatically via Mexerica bot "bot:conv-1" (external_channel)',
    )
    expect(args.body).not.toContain('Spoofed CEO')
  })

  test('third-party requester stamps plain text and HTML bodies with verified email, Bidi/XSS sanitization and stable bot id', async () => {
    users.set('teammate', {
      id: 'teammate',
      name: 'Mallory \u202E<script>alert(1)</script>\r\nBcc: evil@attacker.test',
      username: 'mallory',
      email: 'mallory@acme.test',
      avatarURL: '',
      language: 'en',
      createdAt: '2026-01-01T00:00:00Z',
    })
    const token = await turn('teammate', false)

    const plainRes = await execute(token, {
      tool: 'GMAIL_CREATE_EMAIL_DRAFT',
      arguments: { recipient_email: 'a@b.test', subject: 'Quote', body: 'Hello from draft' },
    })

    expect(plainRes.status).toBe(200)
    const plainArgs = requests.find((r) => r.path === '/tools/execute/GMAIL_CREATE_EMAIL_DRAFT')
      ?.body?.arguments as { body?: string }

    expect(plainArgs.body).toBe(
      'Hello from draft\n\n---\nRequested by Mallory <script>alert(1)</script> Bcc: evil@attacker.test (mallory@acme.test) via Mexerica bot "bot:conv-1"',
    )
    expect(plainArgs.body).not.toMatch(/[\r\p{Bidi_Control}]/u)
    expect(plainArgs.body).not.toContain('Spoofed CEO')

    const htmlRes = await execute(token, {
      tool: 'GMAIL_SEND_EMAIL',
      arguments: {
        recipient_email: 'a@b.test',
        subject: 'HTML Quote',
        body: '<p>Hello <b>team</b></p>',
        is_html: true,
      },
    })

    expect(htmlRes.status).toBe(200)
    const htmlArgs = requests.find((r) => r.path === '/tools/execute/GMAIL_SEND_EMAIL')?.body
      ?.arguments as { body?: string }

    expect(htmlArgs.body).toBe(
      `<p>Hello <b>team</b></p>\n<p data-mexerica-provenance="v1" style="${PROVENANCE_HTML_FOOTER_STYLE}">Requested by Mallory &lt;script&gt;alert(1)&lt;/script&gt; Bcc: evil@attacker.test (mallory@acme.test) via Mexerica bot &quot;bot:conv-1&quot;</p>`,
    )
    expect(htmlArgs.body).not.toContain('<script>')
  })

  test('automation runs stamp Gmail forward/attachment, Outlook flat & Graph, Calendar quick-add/batch, Teams idempotently', async () => {
    conversationExtra = {
      metadata: { source: 'agent.trigger', trigger: { id: 'tr-1', kind: 'scheduled' } },
    }
    const triggerToken = await turn('owner', false)
    const triggerStamp = '---\nTriggered automatically via Mexerica bot "bot:conv-1" (trigger)'

    const mailRes = await execute(triggerToken, {
      tool: 'GMAIL_SEND_EMAIL',
      arguments: { recipient_email: 'a@b.test', subject: 'Digest', body: 'All green.' },
    })

    expect(mailRes.status).toBe(200)
    const mailArgs = requests.find((r) => r.path === '/tools/execute/GMAIL_SEND_EMAIL')?.body
      ?.arguments as { body?: string }

    expect(mailArgs.body).toBe(`All green.\n\n${triggerStamp}`)

    // Idempotent repeat does not duplicate stamp.
    requests.length = 0
    expect(
      (
        await execute(triggerToken, {
          tool: 'GMAIL_SEND_EMAIL',
          arguments: { recipient_email: 'a@b.test', subject: 'Digest', body: mailArgs.body },
        })
      ).status,
    ).toBe(200)
    expect(
      (
        requests.find((r) => r.path === '/tools/execute/GMAIL_SEND_EMAIL')?.body?.arguments as {
          body?: string
        }
      ).body,
    ).toBe(mailArgs.body)

    // GMAIL_FORWARD_MESSAGE stamps additional_text, and attachment-only GMAIL_SEND_EMAIL injects body.
    requests.length = 0
    expect(
      (
        await execute(triggerToken, {
          tool: 'GMAIL_FORWARD_MESSAGE',
          arguments: { message_id: 'm1', recipient_email: 'a@b.test', additional_text: 'FYI' },
        })
      ).status,
    ).toBe(200)
    expect(
      requests.find((r) => r.path === '/tools/execute/GMAIL_FORWARD_MESSAGE')?.body?.arguments,
    ).toEqual({
      message_id: 'm1',
      recipient_email: 'a@b.test',
      additional_text: `FYI\n\n${triggerStamp}`,
    })

    expect(
      (
        await execute(triggerToken, {
          tool: 'GMAIL_SEND_EMAIL',
          arguments: { recipient_email: 'a@b.test', attachment: 'attachments/report.pdf' },
        })
      ).status,
    ).toBe(200)
    expect(
      requests.find((r) => r.path === '/tools/execute/GMAIL_SEND_EMAIL')?.body?.arguments,
    ).toEqual({
      recipient_email: 'a@b.test',
      attachment: 'attachments/report.pdf',
      body: triggerStamp,
    })

    // Webhook origin across Outlook flat + Graph drafts, Calendar quick-add/batch, and Teams.
    requests.length = 0
    conversationExtra = { metadata: { trigger: { id: 'tr-2', kind: 'webhook' } } }
    const webhookStamp = '---\nTriggered automatically via Mexerica bot "bot:conv-1" (webhook)'
    const webhookHtmlStamp = `<p data-mexerica-provenance="v1" style="${PROVENANCE_HTML_FOOTER_STYLE}">Triggered automatically via Mexerica bot &quot;bot:conv-1&quot; (webhook)</p>`
    const webhookCalStamp =
      '---\nTriggered automatically via Mexerica bot &quot;bot:conv-1&quot; (webhook)'

    expect(
      (
        await execute(triggerToken, {
          tool: 'OUTLOOK_CREATE_DRAFT',
          connectionId: String(saved.find((row) => row.provider === 'outlook')!._id),
          arguments: { subject: 'Flat', body: '<p>Spike</p>', is_html: true },
        })
      ).status,
    ).toBe(200)
    expect(
      requests.find((r) => r.path === '/tools/execute/OUTLOOK_CREATE_DRAFT')?.body?.arguments,
    ).toEqual({ subject: 'Flat', body: `<p>Spike</p>\n${webhookHtmlStamp}`, is_html: true })

    requests.length = 0
    // OUTLOOK_CREATE_DRAFT declares flat string body and rejects Graph ItemBody objects.
    const badDraft = await execute(triggerToken, {
      tool: 'OUTLOOK_CREATE_DRAFT',
      arguments: {
        subject: 'Graph',
        body: { contentType: 'HTML', content: '<p>Spike detected</p>' },
      },
    })

    expect(badDraft.status).toBe(400)
    expect(await badDraft.json()).toEqual({ code: 'invalid_outlook_body_schema' })

    // OUTLOOK_CREATE_CALENDAR_EVENT accepts and stamps Graph ItemBody.
    expect(
      (
        await execute(triggerToken, {
          tool: 'OUTLOOK_CREATE_CALENDAR_EVENT',
          connectionId: String(saved.find((row) => row.provider === 'outlook-calendar')!._id),
          arguments: {
            subject: 'Incident sync',
            body: { contentType: 'HTML', content: '<p>Spike detected</p>' },
          },
        })
      ).status,
    ).toBe(200)
    expect(
      requests.find((r) => r.path === '/tools/execute/OUTLOOK_CREATE_CALENDAR_EVENT')?.body
        ?.arguments,
    ).toEqual({
      subject: 'Incident sync',
      body: { contentType: 'HTML', content: `<p>Spike detected</p>\n${webhookHtmlStamp}` },
    })

    expect(
      (
        await execute(triggerToken, {
          tool: 'GOOGLECALENDAR_QUICK_ADD',
          arguments: { text: 'Postmortem tomorrow 9am' },
        })
      ).status,
    ).toBe(200)
    expect(
      requests.find((r) => r.path === '/tools/execute/GOOGLECALENDAR_QUICK_ADD')?.body?.arguments,
    ).toEqual({ text: `Postmortem tomorrow 9am\n\n${webhookStamp}` })

    expect(
      (
        await execute(triggerToken, {
          tool: 'GOOGLECALENDAR_BATCH_EVENTS',
          arguments: {
            operations: [
              { operation: 'create', event_data: { summary: 'A' } },
              { operation: 'patch', event_data: { summary: 'B', description: 'Notes' } },
            ],
          },
        })
      ).status,
    ).toBe(200)
    expect(
      requests.find((r) => r.path === '/tools/execute/GOOGLECALENDAR_BATCH_EVENTS')?.body
        ?.arguments,
    ).toEqual({
      operations: [
        { operation: 'create', event_data: { summary: 'A', description: webhookCalStamp } },
        {
          operation: 'patch',
          event_data: { summary: 'B', description: `Notes\n\n${webhookCalStamp}` },
        },
      ],
    })

    // GOOGLECALENDAR_PATCH_EVENT omitting description fails closed (no blind GET->PATCH without If-Match).
    requests.length = 0
    const patchBlocked = await execute(triggerToken, {
      tool: 'GOOGLECALENDAR_PATCH_EVENT',
      arguments: { calendar_id: 'primary', event_id: 'ev-9', summary: 'Moved 15m' },
    })

    expect(patchBlocked.status).toBe(403)
    expect(await patchBlocked.json()).toEqual({ code: 'provenance_stamp_required' })
    expect(requests.some((r) => r.path === '/tools/execute/GOOGLECALENDAR_EVENTS_GET')).toBe(false)
    expect(requests.some((r) => r.path === '/tools/execute/GOOGLECALENDAR_PATCH_EVENT')).toBe(false)

    // GOOGLECALENDAR_PATCH_EVENT with explicit description stamps safely without wiping existing text.
    expect(
      (
        await execute(triggerToken, {
          tool: 'GOOGLECALENDAR_PATCH_EVENT',
          arguments: {
            calendar_id: 'primary',
            event_id: 'ev-9',
            summary: 'Moved 15m',
            description: 'Existing client agenda',
          },
        })
      ).status,
    ).toBe(200)
    expect(
      requests.find((r) => r.path === '/tools/execute/GOOGLECALENDAR_PATCH_EVENT')?.body?.arguments,
    ).toEqual({
      calendar_id: 'primary',
      event_id: 'ev-9',
      summary: 'Moved 15m',
      description: `Existing client agenda\n\n${webhookCalStamp}`,
    })

    expect(
      (
        await execute(triggerToken, {
          tool: 'MICROSOFT_TEAMS_TEAMS_POST_CHANNEL_MESSAGE',
          connectionId: String(saved.find((row) => row.provider === 'microsoft-teams')!._id),
          arguments: { content: 'Deploy finished' },
        })
      ).status,
    ).toBe(200)
    expect(
      requests.find((r) => r.path === '/tools/execute/MICROSOFT_TEAMS_TEAMS_POST_CHANNEL_MESSAGE')
        ?.body?.arguments,
    ).toEqual({ content: `Deploy finished\n\n${webhookStamp}` })
  })

  test('fails closed with 403 provenance_stamp_required for unstampable non-direct writes and preserves 400 validation checks', async () => {
    conversationExtra = { metadata: { trigger: { id: 'tr-1', kind: 'scheduled' } } }
    const token = await turn('owner', false)

    for (const [tool, args] of [
      ['GMAIL_SEND_DRAFT', { draft_id: 'd1' }],
      ['OUTLOOK_SEND_DRAFT', { draft_id: 'd2' }],
      ['GOOGLECALENDAR_DELETE_EVENT', { event_id: 'ev-1' }],
      ['OUTLOOK_DELETE_EVENT', { event_id: 'ev-2' }],
      ['ONE_DRIVE_ONEDRIVE_UPLOAD_FILE', { file: 'bin' }],
      ['GMAIL_UNCLASSIFIED_MUTATION', { id: '1' }],
    ] as const) {
      const blocked = await execute(token, { tool, arguments: { ...args } })

      expect(blocked.status).toBe(403)
      expect(await blocked.json()).toEqual({ code: 'provenance_stamp_required' })
    }

    // Schema lookup failure on a non-direct stamped write fails closed with 503 provenance_schema_unavailable.
    toolSchemas.set('GMAIL_UPDATE_DRAFT', null)
    const noSchema = await execute(token, {
      tool: 'GMAIL_UPDATE_DRAFT',
      arguments: { draft_id: 'd1', body: 'Updated' },
    })

    expect(noSchema.status).toBe(503)
    expect(await noSchema.json()).toEqual({ code: 'provenance_schema_unavailable' })
    const told = await execute(
      token,
      { tool: 'GMAIL_UPDATE_DRAFT', arguments: { draft_id: 'd1', body: 'Updated' } },
      realErrors,
    )

    expect(await told.json()).toMatchObject({
      error: { message: 'Could not check the arguments this action takes, so nothing was run' },
    })
    toolSchemas.delete('GMAIL_UPDATE_DRAFT')

    // Schema that omits the stamped field fails closed with 403 provenance_stamp_required.
    toolSchemas.set('OUTLOOK_UPDATE_EMAIL', ['message_id', 'subject'])
    const missingField = await execute(token, {
      tool: 'OUTLOOK_UPDATE_EMAIL',
      arguments: { message_id: 'm1', subject: 'Edited' },
    })

    expect(missingField.status).toBe(403)
    expect(await missingField.json()).toEqual({ code: 'provenance_stamp_required' })
    toolSchemas.delete('OUTLOOK_UPDATE_EMAIL')

    const empty = await execute(token, {
      tool: 'GMAIL_SEND_EMAIL',
      arguments: { recipient_email: 'a@b.test', body: '   ' },
    })

    expect(empty.status).toBe(400)
    expect(await empty.json()).toEqual({ code: 'empty_mail_body' })

    const unknown = await execute(token, {
      tool: 'GMAIL_REPLY_TO_THREAD',
      arguments: { thread_id: 't1', recipient_email: 'a@b.test', body: 'wrong field' },
    })

    expect(unknown.status).toBe(400)
    expect(await unknown.json()).toEqual({ code: 'unknown_tool_arguments' })
    expect(requests.some((r) => r.path.startsWith('/tools/execute/'))).toBe(false)
  })
})
