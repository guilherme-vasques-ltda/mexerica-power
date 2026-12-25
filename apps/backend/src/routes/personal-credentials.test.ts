// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { updateConversationCredentialAccess } from '@/lib/agent/db/conversations'
import { mintPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { AppError } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useAuthMiddleware } from '@/lib/test/doubles/auth-middleware'
import { useByosSecrets } from '@/lib/test/doubles/byos-secrets'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useDb } from '@/lib/test/doubles/db'
import { useModels } from '@/lib/test/doubles/models'
import { useTokenRevocation } from '@/lib/test/doubles/token-revocation'

import { personalCredentialTokenRoutes } from './personal-credential-handouts'
import { personalCredentialRoutes } from './personal-credentials'

import type { AgentCredentialAccess } from '@/lib/agent/db'
import type { EncryptedSecret } from '@/lib/byos/secrets'
import type { AuthVariables } from '@/middleware/auth'
import type { Context, Next } from 'hono'

// Revocation has its own suite; these tokens are never revoked.
useTokenRevocation({ isTokenRevoked: async () => false, inheritRevocation: async () => false })

type Doc = Record<string, unknown>

const pending: Doc[] = []
const saved: Doc[] = []
const owners: Doc[] = []
const bots: Doc[] = []

function matches(doc: Doc, filter: Doc): boolean {
  return Object.entries(filter).every(([key, value]) => {
    if (key === '$or') return (value as Doc[]).some((part) => matches(doc, part))
    if (key === '$nor') return !(value as Doc[]).some((part) => matches(doc, part))

    const current = key
      .split('.')
      .reduce<unknown>((entry, part) => (entry as Doc | undefined)?.[part], doc)

    if (value && typeof value === 'object' && !(value instanceof Date)) {
      if ('$exists' in value) return (current !== undefined) === value.$exists
      if ('$gt' in value) return (current as Date) > (value.$gt as Date)
      if ('$in' in value) return (value.$in as unknown[]).includes(current)
      if ('$ne' in value) return current !== value.$ne
      if ('$type' in value) return typeof current === value.$type
    }

    if (value instanceof ObjectId) return String(current) === value.toHexString()

    return current === value
  })
}

function collection(rows: Doc[]) {
  const apply = (doc: Doc, { $set, $inc, $push }: { $set?: Doc; $inc?: Doc; $push?: Doc }) => {
    Object.assign(doc, $set)
    for (const [key, amount] of Object.entries($inc ?? {}))
      doc[key] = Number(doc[key] ?? 0) + Number(amount)
    for (const [key, value] of Object.entries($push ?? {}))
      doc[key] = [...((doc[key] as unknown[]) ?? []), value]
  }

  return {
    insertOne: (doc: Doc) => {
      rows.push(doc)

      return Promise.resolve({ acknowledged: true })
    },
    findOne: (filter: Doc) => Promise.resolve(rows.find((doc) => matches(doc, filter)) ?? null),
    find: (filter: Doc) => {
      const query = {
        toArray: async () => rows.filter((doc) => matches(doc, filter)),
        sort: () => query,
      }

      return query
    },
    countDocuments: (filter: Doc) =>
      Promise.resolve(rows.filter((doc) => matches(doc, filter)).length),
    findOneAndDelete: (filter: Doc) => {
      const index = rows.findIndex((doc) => matches(doc, filter))

      return Promise.resolve(index < 0 ? null : rows.splice(index, 1)[0])
    },
    findOneAndUpdate: (
      filter: Doc,
      update: { $set?: Doc; $setOnInsert?: Doc; $inc?: Doc },
      options?: { returnDocument?: string; upsert?: boolean },
    ) => {
      let doc = rows.find((row) => matches(row, filter))
      const before = doc && { ...doc }

      if (!doc && options?.upsert) {
        doc = { ...filter, ...update.$setOnInsert }
        rows.push(doc)
      }
      if (doc) apply(doc, update)

      return Promise.resolve((options?.returnDocument === 'after' ? doc : before) ?? null)
    },
    updateOne: async (
      filter: Doc,
      update: { $set?: Doc; $push?: Doc },
      options?: { upsert?: boolean },
    ) => {
      let doc = rows.find((row) => matches(row, filter))

      if (!doc && options?.upsert) {
        doc = { ...filter }
        rows.push(doc)
      }
      if (doc) apply(doc, update)

      return { matchedCount: doc ? 1 : 0 }
    },
  }
}

const fakeSeal = (plaintext: string) => ({ plaintext }) as unknown as EncryptedSecret

// TEAM has its own Google OAuth client unless a test clears it; everyone but
// 'outsider' is a member.
const TEAM = new ObjectId().toHexString()
const TEAM_B = new ObjectId().toHexString()
const TEAM_B_CLIENT = {
  clientId: 'b.apps.googleusercontent.com',
  encryptedClientSecret: fakeSeal('b-secret'),
}
let teamClient: { clientId: string; encryptedClientSecret: EncryptedSecret } | null = null

useDb({
  db: () => ({
    collection: (name: string) =>
      collection(name === 'mexerica_gmail_account_owners' ? owners : bots),
  }),
  withTransaction: (body) => body({} as never),
})

useModels({
  personalCredentialPendingOAuth: () => collection(pending),
  personalCredentials: () => collection(saved),
  teamByosBindings: () => ({
    findOne: (filter: { _id: ObjectId }) => {
      const client = { [TEAM]: teamClient, [TEAM_B]: TEAM_B_CLIENT }[filter._id.toHexString()]

      return Promise.resolve(client ? { googleOAuthClient: client } : null)
    },
  }),
})
// Members removed while their authorization was in flight.
const removed = new Set<string>()

useIdentity({
  getTeamMembership: (userId: string, teamId: string) =>
    Promise.resolve(
      (teamId === TEAM || teamId === TEAM_B) && userId !== 'outsider' && !removed.has(userId)
        ? { role: 'MEMBER', team: { id: teamId, name: teamId === TEAM ? 'Acme' : 'Beta' } }
        : null,
    ),
})
const fakeOpen = (envelope: EncryptedSecret) =>
  (envelope as unknown as { plaintext: string }).plaintext

useByosSecrets({
  encryptGithubSecret: fakeSeal,
  decryptGithubSecret: fakeOpen,
  encryptLinearSecret: fakeSeal,
  decryptLinearSecret: fakeOpen,
})
// The signed-in member is whoever the test names in x-test-user.
useAuthMiddleware({
  requireAuth: async (c: Context<{ Variables: AuthVariables }>, next: Next) => {
    c.set('userId', c.req.header('x-test-user') ?? '')
    await next()
  },
})

const saveConfig = {
  github: { ...config.byos.github },
  linear: { ...config.byos.linear },
  publicBackendUrl: config.agent.publicBackendUrl,
  mexericaGmailAccounts: config.byos.mexericaGmailAccounts,
  directOAuth: config.byos.mexericaGoogleDirectOAuth,
}

// As in production: GitHub's install redirect is a desktop deep link, so the
// callback has to come from the backend's public URL, not the setup redirect.
Object.assign(config.agent, { publicBackendUrl: 'https://api.nuphos.test/' })

Object.assign(config.byos.github, {
  clientId: 'Iv1.client',
  clientSecret: 'gh-secret',
  setupRedirect: 'mexerica://github-callback',
  encryptionKey: 'k',
})
Object.assign(config.byos.linear, {
  clientId: 'lin-client',
  clientSecret: 'lin-secret',
  setupRedirect: 'https://elsewhere.test/linear-app/setup',
  encryptionKey: 'k',
})
afterAll(() => {
  Object.assign(config.byos.github, saveConfig.github)
  Object.assign(config.byos.linear, saveConfig.linear)
  Object.assign(config.agent, { publicBackendUrl: saveConfig.publicBackendUrl })
  config.byos.mexericaGmailAccounts = saveConfig.mexericaGmailAccounts
  config.byos.mexericaGoogleDirectOAuth = saveConfig.directOAuth
})

// Each provider's token exchange and identity lookup, answered for the approver.
const fetchSpy = spyOn(globalThis, 'fetch')
const revoked: string[] = []
let googleTokenRequest: URLSearchParams | null = null

afterAll(() => fetchSpy.mockRestore())
fetchSpy.mockImplementation(((input: string | URL | Request, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input)

  if (url.includes('github.com/login/oauth/access_token'))
    return Promise.resolve(
      Response.json({ access_token: 'ghu_v', refresh_token: 'ghr_v', expires_in: 28_800 }),
    )
  if (url.endsWith('/user')) return Promise.resolve(Response.json({ id: 9, login: 'victim' }))
  if (url.includes('linear.app/oauth/token'))
    return Promise.resolve(Response.json({ access_token: 'lin_v', expires_in: 3600 }))
  if (url.includes('linear.app/graphql'))
    return Promise.resolve(
      Response.json({
        data: {
          viewer: { id: 'u9', name: 'victim' },
          organization: { id: 'org-1', name: 'Acme', urlKey: 'acme' },
        },
      }),
    )

  if (url.includes('oauth2.googleapis.com/token')) {
    googleTokenRequest = new URLSearchParams((init?.body as string | undefined) ?? '')

    return Promise.resolve(
      Response.json({ access_token: 'ya29_v', refresh_token: 'g_refresh', expires_in: 3599 }),
    )
  }
  if (url.includes('googleapis.com/oauth2/v2/userinfo'))
    return Promise.resolve(Response.json(googleUser))
  if (url.includes('oauth2.googleapis.com/revoke')) {
    revoked.push(url)

    return Promise.resolve(new Response(null, { status: 200 }))
  }

  return Promise.reject(new Error(`unexpected fetch ${url}`))
}) as typeof fetch)

const app = new Hono<{ Variables: AuthVariables }>()

app.onError((error, c) =>
  error instanceof AppError
    ? c.json({ code: error.code }, error.status as 400)
    : c.json({ code: 'internal' }, 500),
)
app.route('/personal-credentials', personalCredentialRoutes)

function requestStart(provider: string, userId: string, teamId: string | null = TEAM) {
  return app.request(`/personal-credentials/${provider}/start`, {
    method: 'POST',
    headers: { 'x-test-user': userId, 'content-type': 'application/json' },
    body: JSON.stringify(teamId ? { teamId } : {}),
  })
}

async function start(provider: string, userId: string, teamId = TEAM): Promise<string> {
  const res = await requestStart(provider, userId, teamId)

  expect(res.status).toBe(200)
  const { state, authorizeUrl } = (await res.json()) as { state: string; authorizeUrl: string }

  expect(new URL(authorizeUrl).searchParams.get('redirect_uri')).toBe(
    `https://api.nuphos.test/personal-credentials/${provider}/callback`,
  )

  return state
}

/** Follows the provider redirect and returns the deep link the callback page opens. */
async function callback(provider: string, state: string): Promise<URL> {
  const res = await app.request(
    `/personal-credentials/${provider}/callback?state=${state}&code=provider-code`,
  )
  const html = await res.text()
  const href = /location\.href = "([^"]+)"/u.exec(html)?.[1] ?? ''

  return new URL(JSON.parse(`"${href}"`) as string)
}

function complete(provider: string, userId: string, state: string, code: string) {
  return app.request(`/personal-credentials/${provider}/complete`, {
    method: 'POST',
    headers: { 'x-test-user': userId, 'content-type': 'application/json' },
    body: JSON.stringify({ state, code }),
  })
}

let googleUser = { id: 'g9', email: 'victim' }

beforeEach(() => {
  config.byos.mexericaGoogleDirectOAuth = true
  config.byos.mexericaGmailAccounts = saveConfig.mexericaGmailAccounts
  owners.length = 0
  bots.length = 0
  googleUser = { id: 'g9', email: 'victim' }
  pending.length = 0
  saved.length = 0
  revoked.length = 0
  removed.clear()
  googleTokenRequest = null
  teamClient = {
    clientId: 'team.apps.googleusercontent.com',
    encryptedClientSecret: fakeSeal('team-secret'),
  }
})

describe.each(['github', 'linear', 'gmail', 'google-drive', 'google-calendar'])(
  '%s Personal Credential OAuth',
  (provider) => {
    test('the starter claims the staged grant with the callback code', async () => {
      const state = await start(provider, 'alice')
      const link = await callback(provider, state)

      expect(link.protocol).toBe('mexerica:')
      expect(saved).toHaveLength(0)
      const res = await complete(provider, 'alice', state, link.searchParams.get('code') ?? '')

      expect(res.status).toBe(200)
      expect(saved).toMatchObject([{ userId: 'alice', provider, login: 'victim' }])
    })

    test('an error return names the sign-in it ends, so the app can tell it from another', async () => {
      const state = await start(provider, 'alice')
      const refused = await app.request(
        `/personal-credentials/${provider}/callback?state=${state}&error=access_denied`,
      )
      const href = /location\.href = "([^"]+)"/u.exec(await refused.text())?.[1] ?? ''
      const link = new URL(JSON.parse(`"${href}"`) as string)

      expect(link.searchParams.get('error')).toBe('access_denied')
      expect(link.searchParams.get('state')).toBe(state)
      expect(saved).toHaveLength(0)
    })

    test('another member cannot claim a grant someone else started', async () => {
      const state = await start(provider, 'attacker')
      const link = await callback(provider, state)
      const code = link.searchParams.get('code') ?? ''

      // The victim's app holds the code but did not start the flow.
      expect((await complete(provider, 'victim', state, code)).status).toBe(404)
      // The starter never receives the code, and guessing it fails.
      expect((await complete(provider, 'attacker', state, 'guessed')).status).toBe(404)
      expect(saved).toHaveLength(0)
    })

    test('a refusal from the provider carries the state of its request', async () => {
      const state = await start(provider, 'alice')
      const res = await app.request(
        `/personal-credentials/${provider}/callback?state=${state}&error=access_denied`,
      )
      const href = /location\.href = "([^"]+)"/u.exec(await res.text())?.[1] ?? ''
      const link = new URL(JSON.parse(`"${href}"`) as string)

      expect(link.searchParams.get('error')).toBe('access_denied')
      expect(link.searchParams.get('state')).toBe(state)
    })

    test('a claim and a callback are single-use', async () => {
      const state = await start(provider, 'alice')
      const link = await callback(provider, state)
      const code = link.searchParams.get('code') ?? ''

      expect((await callback(provider, state)).searchParams.get('error')).toBe('invalid_state')
      expect((await complete(provider, 'alice', state, code)).status).toBe(200)
      expect((await complete(provider, 'alice', state, code)).status).toBe(404)
    })

    test('an expired request or staged grant is refused', async () => {
      const state = await start(provider, 'alice')

      pending[0]!.expiresAt = new Date(Date.now() - 1000)
      expect((await callback(provider, state)).searchParams.get('error')).toBe('invalid_state')

      const fresh = await start(provider, 'alice')
      const code = (await callback(provider, fresh)).searchParams.get('code') ?? ''

      pending.find((doc) => doc._id === fresh)!.expiresAt = new Date(Date.now() - 1000)
      expect((await complete(provider, 'alice', fresh, code)).status).toBe(404)
      expect(saved).toHaveLength(0)
    })
  },
)

describe('Google Personal Credentials', () => {
  test('each provider asks Google for its own scopes with offline access', async () => {
    for (const [provider, scope] of [
      [
        'gmail',
        'https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/gmail.settings.basic https://www.googleapis.com/auth/contacts.readonly',
      ],
      ['google-drive', 'https://www.googleapis.com/auth/drive'],
      ['google-calendar', 'https://www.googleapis.com/auth/calendar.events'],
    ] as const) {
      const res = await requestStart(provider, 'alice')
      const url = new URL(((await res.json()) as { authorizeUrl: string }).authorizeUrl)

      expect(url.searchParams.get('client_id')).toBe('team.apps.googleusercontent.com')
      expect(url.searchParams.get('scope')).toBe(`openid email ${scope}`)
      expect(url.searchParams.get('access_type')).toBe('offline')
      expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    }
  })

  test('the code is exchanged with the team’s client and the grant records the team', async () => {
    const state = await start('gmail', 'alice')
    const link = await callback('gmail', state)

    expect(googleTokenRequest?.get('client_id')).toBe('team.apps.googleusercontent.com')
    expect(googleTokenRequest?.get('client_secret')).toBe('team-secret')
    expect(
      (await complete('gmail', 'alice', state, link.searchParams.get('code') ?? '')).status,
    ).toBe(200)
    expect(saved).toMatchObject([
      { userId: 'alice', provider: 'gmail', teamId: TEAM, workspaceName: 'Acme' },
    ])
  })

  test('a second Google account is added beside the first, and reconnecting one replaces only it', async () => {
    const connect = async (account: { id: string; email: string }) => {
      googleUser = account
      const state = await start('gmail', 'alice')
      const link = await callback('gmail', state)

      return complete('gmail', 'alice', state, link.searchParams.get('code') ?? '')
    }
    const a = (await (await connect({ id: 'ga', email: 'a@example.com' })).json()) as { id: string }
    const b = (await (await connect({ id: 'gb', email: 'b@example.com' })).json()) as { id: string }

    expect(a.id).not.toBe(b.id)
    expect(saved.map((doc) => doc.login)).toEqual(['a@example.com', 'b@example.com'])
    const again = (await (await connect({ id: 'ga', email: 'a@example.com' })).json()) as {
      id: string
    }

    expect(again.id).toBe(a.id)
    expect(saved).toHaveLength(2)
    const listed = await app.request('/personal-credentials', {
      headers: { 'x-test-user': 'alice' },
    })

    expect(
      ((await listed.json()) as { credentials: { id: string }[] }).credentials.map((c) => c.id),
    ).toEqual([a.id, b.id])
  })

  test('disconnecting one of two accounts needs its id and leaves the other working', async () => {
    const a = googleGrant('alice', 'gmail', 'mail-a')
    const b = {
      ...googleGrant('alice', 'gmail', 'mail-b'),
      providerUserId: 'alice-b',
      login: 'b@example.com',
    }

    saved.push(a, b)
    expect((await disconnect('gmail')).status).toBe(409)
    expect(saved).toHaveLength(2)
    const res = await app.request(
      `/personal-credentials/gmail?teamId=${TEAM}&connectionId=${(a._id as ObjectId).toHexString()}`,
      { method: 'DELETE', headers: { 'x-test-user': 'alice' } },
    )

    expect(res.status).toBe(204)
    expect(saved).toEqual([b])
    expect(revoked).toHaveLength(1)
    const bad = await app.request(`/personal-credentials/gmail?teamId=${TEAM}&connectionId=nope`, {
      method: 'DELETE',
      headers: { 'x-test-user': 'alice' },
    })

    expect(bad.status).toBe(404)
    expect(saved).toEqual([b])
  })

  test('a member removed before approving is refused, and nothing is stored', async () => {
    const state = await start('gmail', 'alice')

    removed.add('alice')
    const link = await callback('gmail', state)

    expect(link.searchParams.get('error')).toBe('forbidden')
    // The return names its sign-in, so the app can tell it from an unrelated one.
    expect(link.searchParams.get('state')).toBe(state)
    // Refused before the exchange, so the code was never traded for a grant.
    expect(googleTokenRequest).toBeNull()
    expect(saved).toHaveLength(0)
  })

  test('connecting needs a team the member belongs to, with a client', async () => {
    const code = async (res: Response) => ((await res.json()) as { code: string }).code

    expect((await requestStart('gmail', 'alice', null)).status).toBe(403)
    expect((await requestStart('gmail', 'outsider')).status).toBe(403)
    teamClient = null
    const res = await requestStart('google-drive', 'alice')

    expect(res.status).toBe(409)
    expect(await code(res)).toBe('google_oauth_client_not_configured')
    expect(pending).toHaveLength(0)
  })

  test('a member of two teams keeps a grant per team, each from that team’s client', async () => {
    for (const [teamId, clientId] of [
      [TEAM, 'team.apps.googleusercontent.com'],
      [TEAM_B, 'b.apps.googleusercontent.com'],
    ]) {
      const state = await start('gmail', 'alice', teamId)
      const link = await callback('gmail', state)

      expect(googleTokenRequest?.get('client_id')).toBe(clientId)
      expect(
        (await complete('gmail', 'alice', state, link.searchParams.get('code') ?? '')).status,
      ).toBe(200)
    }
    expect(saved).toMatchObject([
      { provider: 'gmail', teamId: TEAM, workspaceName: 'Acme' },
      { provider: 'gmail', teamId: TEAM_B, workspaceName: 'Beta' },
    ])
    expect(revoked).toHaveLength(0)
    expect((await disconnect('gmail', TEAM)).status).toBe(204)
    expect(saved).toMatchObject([{ teamId: TEAM_B }])
    expect(revoked).toHaveLength(1)
  })

  test('disconnecting revokes at Google only once no Google grant remains', async () => {
    saved.push(googleGrant('alice', 'gmail', 'mail'), googleGrant('alice', 'google-drive', 'drive'))
    expect((await disconnect('gmail')).status).toBe(204)
    expect(revoked).toHaveLength(0)
    expect((await disconnect('google-drive')).status).toBe(204)
    expect(revoked).toHaveLength(1)
  })
})

const disconnect = (provider: string, teamId = TEAM) =>
  app.request(`/personal-credentials/${provider}?teamId=${teamId}`, {
    method: 'DELETE',
    headers: { 'x-test-user': 'alice' },
  })

function googleGrant(userId: string, provider: string, token: string): Doc {
  return {
    _id: new ObjectId(),
    userId,
    provider,
    providerUserId: userId,
    login: `${userId}@example.com`,
    teamId: TEAM,
    encryptedAccessToken: fakeSeal(token),
    encryptedRefreshToken: fakeSeal(`${token}-refresh`),
    accessTokenExpiresAt: new Date(Date.now() + 60 * 60_000),
    createdAt: new Date(),
    updatedAt: new Date(),
  }
}

/** A turn in conv-1, owned by `owner`. */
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

// conv-1's selection, as the conversation document stores it.
let conversation: {
  userId: string
  teamId?: string
  credentialAccess?: Doc
  claudeCodePreviewContext?: Doc
} | null = null

useAgentDb({
  getConversationBySessionId: async (id) => {
    const found = bots.find((bot) => bot.sessionId === id) ?? conversation

    return found
      ? {
          teamId: TEAM,
          claudeCodePreviewContext: {
            activeTurnKey: 'owner-req-1',
            directTurnNonce: 'owner-req-1',
            activeTurnOrigin: 'user',
            activeTurnHuman: true,
            ownerRequestId: 'msg-1',
          },
          ...found,
        }
      : null
  },
})

describe('Google token handout', () => {
  const handout = new Hono()

  handout.onError((error, c) =>
    error instanceof AppError
      ? c.json({ code: error.code }, error.status as 400)
      : c.json({ code: 'internal' }, 500),
  )
  handout.route('/personal-credentials', personalCredentialTokenRoutes)

  const fetchToken = (provider: string, token?: string) =>
    handout.request(`/personal-credentials/${provider}/token`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })

  beforeEach(() => {
    saved.push(
      googleGrant('owner', 'gmail', 'owner-mail'),
      googleGrant('teammate', 'gmail', 'teammate-mail'),
    )
    conversation = {
      userId: 'owner',
      credentialAccess: { personalCredentialIds: ['gmail', 'google-drive'] },
    }
  })

  test('nothing without the conversation’s selection', async () => {
    conversation = { userId: 'owner', credentialAccess: { personalCredentialIds: ['github'] } }
    const res = await fetchToken('gmail', await turn('owner', true))

    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ code: 'personal_credential_not_selected' })
    conversation = { userId: 'owner', credentialAccess: { personalCredentialIds: [] } }
    expect((await fetchToken('gmail', await turn('owner', true))).status).toBe(403)
  })

  test('as for connectors, a conversation with no list reaches provenance gate instead of selection error', async () => {
    for (const stored of [{ userId: 'owner' }, { userId: 'owner', credentialAccess: {} }]) {
      conversation = stored
      const res = await fetchToken('gmail', await turn('owner', true))

      expect(res.status).toBe(403)
      expect(await res.json()).toEqual({ code: 'provenance_stamp_required' })
    }
  })

  test('raw Google write bearer token handouts are always blocked for conversation runtimes (MEP-900)', async () => {
    // Both direct owner turns and automated/third-party turns must use server-side write proxies, never raw bearer tokens.
    for (const bearer of [
      await turn('owner', true),
      await turn('owner', false),
      await turn('teammate', false),
    ]) {
      const blocked = await fetchToken('gmail', bearer)

      expect(blocked.status).toBe(403)
      expect(await blocked.json()).toEqual({ code: 'provenance_stamp_required' })
    }
  })

  test('each team’s conversations reach provenance gate for their own team grant without leaking a raw token', async () => {
    saved.push({ ...googleGrant('owner', 'gmail', 'owner-mail-b'), teamId: TEAM_B })
    conversation = { ...conversation!, teamId: TEAM_B }
    const res = await fetchToken('gmail', await turn('owner', true, TEAM_B))

    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ code: 'provenance_stamp_required' })
  })

  test('a teammate’s message in someone else’s session gets no token', async () => {
    const res = await fetchToken('gmail', await turn('teammate', true))

    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ code: 'personal_credential_owner_only' })
  })

  test('403 provenance_stamp_required even when the team has no Google OAuth client (raw handout disabled)', async () => {
    teamClient = null
    const res = await fetchToken('gmail', await turn('owner', true))

    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ code: 'provenance_stamp_required' })
  })

  test('404 when the member has not connected the provider', async () => {
    const res = await fetchToken('google-drive', await turn('owner', true))

    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ code: 'personal_credential_not_connected' })
  })

  describe('a member with two Gmail accounts', () => {
    const accounts = () => {
      const a = saved.find((doc) => doc.userId === 'owner')!
      const b = {
        ...googleGrant('owner', 'gmail', 'mail-b'),
        providerUserId: 'owner-b',
        login: 'b@example.com',
      }

      saved.push(b)

      return { a, b }
    }
    const ref = (doc: Doc) => (doc._id as ObjectId).toHexString()
    const named = async (id: string) =>
      handout.request(`/personal-credentials/gmail/token?connectionId=${id}`, {
        headers: { Authorization: `Bearer ${await turn('owner', true)}` },
      })

    test('a selection that ticks only the provider still asks which account, and never hands out a raw token', async () => {
      const { a, b } = accounts()

      // Named account reaches provenance gate (403) instead of handing out raw bearer.
      expect((await named(ref(a))).status).toBe(403)
      expect((await named(ref(b))).status).toBe(403)

      const none = await fetchToken('gmail', await turn('owner', true))

      expect(none.status).toBe(409)
      expect(await none.json()).toEqual({ code: 'personal_credential_account_required' })
    })

    test('another member’s account id is refused, never used', async () => {
      accounts()
      const res = await named(ref(saved.find((doc) => doc.userId === 'teammate')!))

      expect(res.status).toBe(404)
    })
  })

  test('only conversation tokens, and only Google providers', async () => {
    expect((await fetchToken('gmail')).status).toBe(403)
    expect((await fetchToken('dropbox', await turn('owner', true))).status).toBe(404)
  })

  test('turning off Google direct prevents direct OAuth without deleting grants, and re-enabling still blocks raw bearer handouts', async () => {
    const bearer = await turn('owner', true)

    config.byos.mexericaGoogleDirectOAuth = false
    const denied = await fetchToken('gmail', bearer)

    expect(denied.status).toBe(409)
    expect(await denied.json()).toEqual({ code: 'google_direct_oauth_disabled' })
    expect(saved.some((doc) => doc.login === 'owner@example.com')).toBe(true)
    config.byos.mexericaGoogleDirectOAuth = true
    const blocked = await fetchToken('gmail', bearer)

    expect(blocked.status).toBe(403)
    expect(await blocked.json()).toEqual({ code: 'provenance_stamp_required' })
  })
})

test('disabled Google direct cannot start without Composio or stage and claim a direct flow already in progress', async () => {
  const inBrowser = await start('gmail', 'owner')
  const alreadyStaged = await start('gmail', 'owner')
  const stagedLink = await callback('gmail', alreadyStaged)

  config.byos.mexericaGoogleDirectOAuth = false
  googleTokenRequest = null
  const response = await requestStart('gmail', 'owner')

  expect(response.status).toBe(409)
  expect(await response.json()).toEqual({ code: 'google_direct_oauth_disabled' })
  expect((await callback('gmail', inBrowser)).searchParams.get('error')).toBe('invalid_state')
  expect(
    (await complete('gmail', 'owner', alreadyStaged, stagedLink.searchParams.get('code') ?? ''))
      .status,
  ).toBe(404)
  expect(googleTokenRequest).toBeNull()
  expect(pending).toHaveLength(2)
  expect(saved).toHaveLength(0)
})

test('older clients keep using their original Gmail account and cannot overwrite a newer Bot pin', async () => {
  const named = `/personal-credentials/gmail-accounts/${TEAM}`
  const auth = { 'x-test-user': 'owner', 'content-type': 'application/json' }
  const completeGmail = async (id: string) => {
    googleUser = { id, email: `${id}@example.test` }
    const state = await start('gmail', 'owner')
    const link = await callback('gmail', state)

    expect(
      (await complete('gmail', 'owner', state, link.searchParams.get('code') ?? '')).status,
    ).toBe(200)
  }
  const bot = {
    sessionId: 'conv-1',
    avatar: 'owl',
    userId: 'owner',
    teamId: TEAM,
    createdAt: new Date(1),
  }
  const botPath = `${named}/bots/${bot.sessionId}`
  const read = (path: string, user = 'owner') =>
    app.request(path, { headers: { 'x-test-user': user } })
  const put = (path: string, payload: Doc) =>
    app.request(path, { method: 'PUT', headers: auth, body: JSON.stringify(payload) })
  const handout = new Hono()

  handout.onError((error, c) =>
    error instanceof AppError
      ? c.json({ code: error.code }, error.status as 400)
      : c.json({ code: 'internal' }, 500),
  )
  handout.route('/personal-credentials', personalCredentialTokenRoutes)
  const token = async (id?: string, actor = 'owner', team = TEAM, sid = bot.sessionId) => {
    const bearer = await mintPreviewMcpToken({
      apiOrigin: 'https://unit-test.invalid',
      userId: actor,
      conversationOwnerUserId: 'owner',
      sessionId: sid,
      teamId: team,
      humanTurn: true,
      ...(actor === 'owner'
        ? { provenance: 'owner_direct' as const, ownerRequestId: 'owner-req-1' }
        : {}),
    })

    const query = id ? `?connectionId=${id}` : ''

    return handout.request(`/personal-credentials/gmail/token${query}`, {
      headers: { Authorization: `Bearer ${bearer}` },
    })
  }
  const disconnect = (id?: string) => {
    const connection = id ? `&connectionId=${id}` : ''

    return app.request(`/personal-credentials/gmail?teamId=${TEAM}${connection}`, {
      method: 'DELETE',
      headers: auth,
    })
  }
  const rename = (id: string, name: string, team = TEAM) =>
    app.request(`/personal-credentials/gmail-accounts/${team}/accounts/${id}`, {
      method: 'PATCH',
      headers: auth,
      body: JSON.stringify({ name }),
    })

  bots.push(bot, {
    sessionId: 'task-child',
    userId: 'owner',
    teamId: TEAM,
    parentSessionId: bot.sessionId,
  })
  await completeGmail('first')
  expect((await read(named)).status).toBe(404)
  config.byos.mexericaGmailAccounts = true
  await completeGmail('second')
  expect((await read(named, 'outsider')).status).toBe(404)
  const { accounts } = (await (await read(named)).json()) as {
    accounts: { id: string; displayName: string }[]
  }
  const a = accounts[0]!.id
  const b = accounts[1]!.id

  expect(accounts.map(({ displayName }) => displayName)).toEqual(['Gmail 1', 'Gmail 2'])
  expect((await rename(a, ' Inbox ')).status).toBe(204)
  expect((await rename(b, 'inbox')).status).toBe(409)
  expect((await rename(b, 'Another', TEAM_B)).status).toBe(404)
  expect(await (await token()).json()).toEqual({ code: 'provenance_stamp_required' })
  expect((await token(b)).status).toBe(403)
  expect((await disconnect()).status).toBe(409)
  expect((await read(botPath, 'teammate')).status).toBe(404)
  expect(await (await read(botPath)).json()).toMatchObject({
    grant: { activeId: a, ids: [a], revision: 0 },
  })

  const managed = {
    _id: new ObjectId(),
    userId: 'owner',
    teamId: TEAM,
    provider: 'gmail',
    login: 'first@example.test',
    composioAccountId: 'ca_reconnected',
  }

  saved.push(managed)
  config.byos.mexericaGoogleDirectOAuth = false
  const frozen = await token()

  expect(frozen.status).toBe(409)
  expect(await frozen.json()).toEqual({ code: 'google_direct_oauth_disabled' })
  expect((await token(String(managed._id))).status).toBe(403)
  config.byos.mexericaGoogleDirectOAuth = true
  saved.pop()

  expect((await put(botPath, { ids: [a, b], activeId: b, revision: 0 })).status).toBe(204)
  expect((await put(botPath, { ids: [a], activeId: a, revision: 0 })).status).toBe(409)
  const oldSelection = { personalCredentialIds: ['gmail'] } as AgentCredentialAccess

  await updateConversationCredentialAccess(bot.sessionId, 'owner', TEAM, oldSelection)
  expect(await (await token()).json()).toEqual({ code: 'provenance_stamp_required' })
  expect(await (await token(b, 'owner', TEAM, 'task-child')).json()).toEqual({
    code: 'provenance_stamp_required',
  })
  expect((await token(a)).status).toBe(403)
  expect((await token(b, 'teammate')).status).toBe(403)
  expect((await token(b, 'owner', TEAM_B)).status).toBe(403)
  config.byos.mexericaGmailAccounts = false
  expect((await read(named)).status).toBe(404)
  expect(await (await token()).json()).toEqual({ code: 'provenance_stamp_required' })
  expect((await disconnect(b)).status).toBe(204)
  expect((await token()).status).toBe(404)
  expect((await token(a)).status).toBe(403)
})

describe('GitHub and Linear handout without a team binding', () => {
  const handout = new Hono()

  handout.onError((error, c) =>
    error instanceof AppError
      ? c.json({ code: error.code }, error.status as 400)
      : c.json({ code: 'internal' }, 500),
  )
  handout.route('/personal-credentials', personalCredentialTokenRoutes)

  const fetchToken = (provider: string, token: string) =>
    handout.request(`/personal-credentials/${provider}/token`, {
      headers: { Authorization: `Bearer ${token}` },
    })
  const grant = (userId: string, provider: string, token: string): Doc => ({
    userId,
    provider,
    login: `${userId}-${provider}`,
    encryptedAccessToken: fakeSeal(token),
    accessTokenExpiresAt: new Date(Date.now() + 60 * 60_000),
    createdAt: new Date(),
    updatedAt: new Date(),
  })

  beforeEach(() => {
    saved.push(
      grant('owner', 'github', 'owner-gh'),
      grant('owner', 'linear', 'owner-lin'),
      grant('teammate', 'github', 'teammate-gh'),
    )
    conversation = {
      userId: 'owner',
      credentialAccess: { personalCredentialIds: ['github', 'linear'] },
    }
  })

  test('raw GitHub and Linear write bearer handouts are always blocked for conversation runtimes (MEP-900)', async () => {
    for (const provider of ['github', 'linear'] as const) {
      const res = await fetchToken(provider, await turn('owner', true))

      expect(res.status).toBe(403)
      expect(await res.json()).toEqual({ code: 'provenance_stamp_required' })
    }
  })

  test('a teammate’s message in the owner’s conversation gets nothing, not even their own', async () => {
    const res = await fetchToken('github', await turn('teammate', true))

    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ code: 'personal_credential_owner_only' })
  })

  test('an automated turn cannot receive a raw write bearer token and must use server-side write proxies (MEP-900)', async () => {
    const res = await fetchToken('github', await turn('teammate', false))

    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ code: 'provenance_stamp_required' })
  })

  test('nothing without the conversation’s selection', async () => {
    conversation = { userId: 'owner', credentialAccess: { personalCredentialIds: ['linear'] } }
    expect((await fetchToken('github', await turn('owner', true))).status).toBe(403)
    conversation = { userId: 'owner', credentialAccess: { personalCredentialIds: [] } }
    expect((await fetchToken('linear', await turn('owner', true))).status).toBe(403)
  })

  test('as for connectors, a conversation with no list reaches provenance gate instead of selection error', async () => {
    conversation = { userId: 'owner', credentialAccess: {} }
    const res = await fetchToken('linear', await turn('owner', true))

    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ code: 'provenance_stamp_required' })
  })

  test('a conversation owned by someone else never hands out the token’s owner grant', async () => {
    conversation = { userId: 'teammate', credentialAccess: { personalCredentialIds: ['github'] } }
    const res = await fetchToken('github', await turn('owner', true))

    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ code: 'personal_credential_not_selected' })
  })

  test('an exchanged token gets none', async () => {
    const limited = await mintPreviewMcpToken({
      apiOrigin: 'https://unit-test.invalid',
      userId: 'owner',
      conversationOwnerUserId: 'owner',
      sessionId: 'conv-1',
      teamId: TEAM,
      humanTurn: true,
      credentialLimit: { github: ['1'] },
    })

    expect((await fetchToken('github', limited)).status).toBe(403)
  })

  test('404 when the owner has not connected that provider', async () => {
    saved.splice(0, saved.length, grant('owner', 'linear', 'owner-lin'))
    const res = await fetchToken('github', await turn('owner', true))

    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ code: 'personal_credential_not_connected' })
  })

  test('blocks direct, automated, and post-steer raw write bearer handouts fail-closed (MEP-900)', async () => {
    conversation = {
      userId: 'owner',
      teamId: TEAM,
      claudeCodePreviewContext: {
        activeTurnKey: 'owner-req-1',
        directTurnNonce: 'owner-req-1',
        activeTurnOrigin: 'user',
        activeTurnHuman: true,
        ownerRequestId: 'msg-1',
      },
      credentialAccess: { personalCredentialIds: ['github', 'linear'] },
    }
    const directToken = await mintPreviewMcpToken({
      apiOrigin: 'https://unit-test.invalid',
      userId: 'owner',
      conversationOwnerUserId: 'owner',
      sessionId: 'conv-1',
      teamId: TEAM,
      humanTurn: true,
      provenance: 'owner_direct',
      ownerRequestId: 'owner-req-1',
    })
    const directRes = await fetchToken('linear', directToken)

    expect(directRes.status).toBe(403)
    expect(await directRes.json()).toEqual({ code: 'provenance_stamp_required' })

    const automatedRes = await fetchToken('github', await turn('owner', false))

    expect(automatedRes.status).toBe(403)
    expect(await automatedRes.json()).toEqual({ code: 'provenance_stamp_required' })

    conversation = { ...conversation, claudeCodePreviewContext: {} }
    const afterSteerRes = await fetchToken('linear', directToken)

    expect(afterSteerRes.status).toBe(403)
    expect(await afterSteerRes.json()).toEqual({ code: 'provenance_stamp_required' })
  })
})
