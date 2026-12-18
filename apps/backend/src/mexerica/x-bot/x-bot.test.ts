// The @mexericabot answer on X against a simulated X (MEP-1071): the API client, the token
// rotation, the one-time connection, the answer job and the routes the extension calls.
import { randomBytes } from 'node:crypto'

import { describe, expect, test } from 'bun:test'

import { Hono } from 'hono'

import { AppError, errorHandler } from '@/lib/errors'

import { sessionSealKeys } from '../whatsapp/session-crypto'
import { ackId, findMention, requestAck, runAck } from './acks'
import { ACCESS_CONTEXT, botAccess, REFRESH_CONTEXT, sealTokens } from './bot-access'
import { finishConnection, startConnection } from './connect'
import { createXBotRoutes, xBotCapabilities } from './routes'
import { ackLanguage, ackTexts } from './words'
import { authorizeUrl, classify, XApiError, xClient } from './x-api'

import type { AckDeps, AckGate, AckRow, AckStatus, AckStore } from './acks'
import type { XBotRouteDeps } from './routes'
import type { AuthVariables } from '@/lib/identity/request-variables'
import type { MiddlewareHandler } from 'hono'
import type { BotTokenRow, BotTokenStore, PendingConnection } from './token-store'

const USER = '64b5f1c2e4b0a1d2c3e4f501'
const OTHER = '64b5f1c2e4b0a1d2c3e4f502'
const TEAM = '64b5f1c2e4b0a1d2c3e4f511'
const POST = '1870000000000000001'
const MENTION = '1870000000000000050'
const keys = sessionSealKeys(
  randomBytes(32).toString('hex'),
  undefined,
  'MEXERICA_X_BOT_TOKEN_KEY',
  'xbot',
)
const T0 = new Date('2026-12-18T12:00:00Z')

const SIGNED_IN: Record<string, string> = { 'Bearer token-a': USER, 'Bearer token-b': OTHER }

/** The app's sign-in, as the routes receive it: a known bearer sets the person, else 401. */
const requireAuth: MiddlewareHandler<{ Variables: AuthVariables }> = async (c, next) => {
  const userId = SIGNED_IN[c.req.header('authorization') ?? '']

  if (!userId) throw new AppError(401, 'unauthorized', 'Sign in')
  c.set('userId', userId)
  await next()
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  })

function memoryTokens(initial: BotTokenRow | null = null) {
  let row = initial
  const pending = new Map<string, PendingConnection>()
  const store: BotTokenStore & { row: () => BotTokenRow | null } = {
    row: () => row,
    read: async () => (row ? structuredClone(row) : null),
    async claimRefresh(version, holder, until, now) {
      if (!row || row.version !== version || row.status !== 'connected') return false
      if (row.lockUntil && row.lockUntil > now) return false
      row = { ...row, lockHolder: holder, lockUntil: until }

      return true
    },
    async saveRefreshed(version, holder, tokens, now) {
      if (!row || row.version !== version || row.lockHolder !== holder) return false
      const { lockHolder: _h, lockUntil: _u, ...rest } = row

      row = { ...rest, ...tokens, version: version + 1, updatedAt: now }

      return true
    },
    async release(holder) {
      if (row?.lockHolder === holder) {
        const { lockHolder: _h, lockUntil: _u, ...rest } = row

        row = rest
      }
    },
    async expireAccess(version) {
      if (row?.version === version) row = { ...row, accessExpiresAt: new Date(0) }
    },
    async markNeedsReconnect(version, reason, now) {
      if (row?.version === version)
        row = { ...row, status: 'needs_reconnect', statusReason: reason, updatedAt: now }
    },
    async connect(next) {
      row = { _id: 'bot', ...next, version: (row?.version ?? 0) + 1 }
    },
    async addPending(p) {
      pending.set(p._id, p)
    },
    async takePending(state, now) {
      const p = pending.get(state)

      pending.delete(state)

      return p && p.expiresAt > now ? p : null
    },
  }

  return store
}

function connectedRow(expiresAt: Date, access = 'access-1', refresh = 'refresh-1'): BotTokenRow {
  return {
    _id: 'bot',
    ...sealTokens(keys, {
      accessToken: access,
      refreshToken: refresh,
      expiresAt: expiresAt.getTime(),
    }),
    botUserId: '42',
    username: 'mexericabot',
    status: 'connected',
    connectedAt: T0,
    connectedBy: USER,
    updatedAt: T0,
    version: 1,
  }
}

describe('X API client', () => {
  test('reads what each failure means', async () => {
    const now = T0.getTime()

    expect(
      (await classify(json(402, { type: 'https://api.x.com/2/problems/credits-depleted' }), now))
        .kind,
    ).toBe('credits')
    expect(
      (await classify(json(429, { type: 'https://api.x.com/2/problems/usage-capped' }), now)).kind,
    ).toBe('credits')
    const limited = await classify(json(429, {}, { 'retry-after': '90' }), now)

    expect(limited.kind).toBe('rate_limited')
    expect(limited.retryAt).toBe(now + 90_000)
    expect(
      (await classify(json(429, {}, { 'x-rate-limit-reset': '1800000000' }), now)).retryAt,
    ).toBe(1_800_000_000_000)
    expect((await classify(json(401, {}), now)).kind).toBe('auth')
    expect(
      (
        await classify(
          json(403, { detail: 'You are not allowed to create a Tweet with duplicate content.' }),
          now,
        )
      ).kind,
    ).toBe('duplicate')
    expect(
      (
        await classify(
          json(403, {
            detail:
              'You can only reply to or quote posts where you are mentioned or are the author.',
          }),
          now,
        )
      ).kind,
    ).toBe('forbidden')
  })

  test('asks for the bot scopes with PKCE S256', () => {
    const url = new URL(
      authorizeUrl({
        clientId: 'cid',
        redirectUri: 'https://api.example/mexerica/x-bot/oauth/callback',
        state: 's',
        challenge: 'c',
      }),
    )

    expect(url.origin + url.pathname).toBe('https://x.com/i/oauth2/authorize')
    expect(url.searchParams.get('scope')).toBe(
      'tweet.read tweet.write users.read like.read like.write offline.access',
    )
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    expect(url.searchParams.get('redirect_uri')).toBe(
      'https://api.example/mexerica/x-bot/oauth/callback',
    )
  })

  test('refreshes as a confidential client, and a refused refresh means reconnect', async () => {
    const seen: RequestInit[] = []
    const ok = xClient(
      { clientId: 'cid', clientSecret: 'secret' },
      async (_url, init) => {
        seen.push(init!)

        return json(200, { access_token: 'a2', refresh_token: 'r2', expires_in: 7200 })
      },
      () => 1_000,
    )

    expect(await ok.refresh('r1')).toEqual({
      accessToken: 'a2',
      refreshToken: 'r2',
      expiresAt: 7_201_000,
    })
    expect((seen[0]!.headers as Record<string, string>).Authorization).toBe(
      `Basic ${Buffer.from('cid:secret').toString('base64')}`,
    )
    expect(seen[0]!.body as string).toContain('grant_type=refresh_token')
    const refused = xClient({ clientId: 'cid', clientSecret: 'secret' }, async () =>
      json(400, { error: 'invalid_request' }),
    )

    await expect(refused.refresh('r1')).rejects.toMatchObject({ kind: 'auth' })
  })

  test('keeps only well-formed mentions with the post they reply to', async () => {
    const x = xClient({ clientId: 'c', clientSecret: 's' }, async () =>
      json(200, {
        data: [
          {
            id: MENTION,
            text: '@ana @mexericabot salva isso',
            lang: 'pt',
            referenced_tweets: [{ type: 'replied_to', id: POST }],
          },
          { id: 7 },
        ],
      }),
    )

    expect(await x.mentions('t', '42', T0)).toEqual([
      { id: MENTION, text: '@ana @mexericabot salva isso', lang: 'pt', repliedTo: POST },
    ])
  })
})

describe('bot access token', () => {
  test('uses a fresh token as it is', async () => {
    const store = memoryTokens(connectedRow(new Date(T0.getTime() + 3_600_000)))
    const access = await botAccess({
      store,
      client: { refresh: () => Promise.reject(new Error('no')) },
      keys: () => keys,
      now: () => T0,
    })

    expect(access).toEqual({ token: 'access-1', botUserId: '42', version: 1 })
  })

  test('refreshes an expiring token and writes the rotated pair sealed', async () => {
    const store = memoryTokens(connectedRow(new Date(T0.getTime() + 10_000)))
    const used: string[] = []
    const access = await botAccess({
      store,
      client: {
        refresh: async (token) => {
          used.push(token)

          return {
            accessToken: 'access-2',
            refreshToken: 'refresh-2',
            expiresAt: T0.getTime() + 7_200_000,
          }
        },
      },
      keys: () => keys,
      now: () => T0,
    })

    expect(used).toEqual(['refresh-1'])
    expect(access?.token).toBe('access-2')
    const row = store.row()!

    expect(row.version).toBe(2)
    expect(row.lockHolder).toBeUndefined()
    expect(JSON.stringify(row)).not.toContain('refresh-2')
    const again = await botAccess({
      store,
      client: { refresh: () => Promise.reject(new Error('no')) },
      keys: () => keys,
      now: () => T0,
    })

    expect(again?.token).toBe('access-2')
  })

  test('two processes never spend the same refresh token', async () => {
    const store = memoryTokens(connectedRow(new Date(T0.getTime() + 10_000)))
    let refreshes = 0
    const client = {
      refresh: async () => {
        refreshes++
        await new Promise((resolve) => setTimeout(resolve, 5))

        return {
          accessToken: 'access-2',
          refreshToken: 'refresh-2',
          expiresAt: T0.getTime() + 7_200_000,
        }
      },
    }
    const sleep = () => new Promise<void>((resolve) => setTimeout(resolve, 10))
    const [one, two] = await Promise.all([
      botAccess({ store, client, keys: () => keys, now: () => T0, sleep, holder: 'p1' }),
      botAccess({ store, client, keys: () => keys, now: () => T0, sleep, holder: 'p2' }),
    ])

    expect(refreshes).toBe(1)
    expect([one?.token, two?.token]).toEqual(['access-2', 'access-2'])
  })

  test('a refused refresh leaves the bot waiting for a new connection', async () => {
    const store = memoryTokens(connectedRow(new Date(T0.getTime() + 10_000)))
    const access = await botAccess({
      store,
      client: { refresh: () => Promise.reject(new XApiError('auth', 400)) },
      keys: () => keys,
      now: () => T0,
    })

    expect(access).toBeNull()
    expect(store.row()).toMatchObject({
      status: 'needs_reconnect',
      statusReason: 'refresh_refused',
    })
    expect(
      await botAccess({
        store,
        client: { refresh: () => Promise.reject(new Error('x')) },
        keys: () => keys,
        now: () => T0,
      }),
    ).toBeNull()
  })

  test('a token sealed with another key asks for a new connection', async () => {
    const store = memoryTokens(connectedRow(new Date(T0.getTime() + 3_600_000)))
    const other = sessionSealKeys(randomBytes(32).toString('hex'), undefined, 'K', 'xbot')
    const access = await botAccess({
      store,
      client: { refresh: () => Promise.reject(new Error('no')) },
      keys: () => other,
      now: () => T0,
    })

    expect(access).toBeNull()
    expect(store.row()?.statusReason).toBe('token_key')
  })

  test('the two tokens are sealed apart', () => {
    expect(ACCESS_CONTEXT).not.toBe(REFRESH_CONTEXT)
  })
})

describe('one-time connection', () => {
  const deps = (store: BotTokenStore, username: string) => ({
    store,
    client: {
      exchangeCode: async (code: string, verifier: string) => {
        expect(code).toBe('the-code')
        expect(verifier.length).toBeGreaterThan(40)

        return {
          accessToken: 'plain-access-token-one',
          refreshToken: 'plain-refresh-token-one',
          expiresAt: T0.getTime() + 7_200_000,
        }
      },
      me: async () => ({ id: '42', username }),
    },
    keys: () => keys,
    clientId: 'cid',
    redirectUri: 'https://api.example/mexerica/x-bot/oauth/callback',
    username: 'mexericabot',
    now: () => T0,
  })

  test('keeps the bot account, sealed', async () => {
    const store = memoryTokens()
    const url = new URL(await startConnection(deps(store, 'MexericaBot'), USER))
    const state = url.searchParams.get('state')!

    expect(await finishConnection(deps(store, 'MexericaBot'), state, 'the-code')).toBe('connected')
    expect(store.row()).toMatchObject({ status: 'connected', botUserId: '42', connectedBy: USER })
    expect(JSON.stringify(store.row())).not.toContain('plain-refresh-token-one')
    expect(await finishConnection(deps(store, 'MexericaBot'), state, 'the-code')).toBe('expired')
  })

  test('refuses any other account', async () => {
    const store = memoryTokens()
    const state = new URL(await startConnection(deps(store, 'someone'), USER)).searchParams.get(
      'state',
    )!

    expect(await finishConnection(deps(store, 'someone'), state, 'the-code')).toBe('wrong_account')
    expect(store.row()).toBeNull()
  })

  test('a start older than ten minutes is gone', async () => {
    const store = memoryTokens()
    const state = new URL(await startConnection(deps(store, 'mexericabot'), USER)).searchParams.get(
      'state',
    )!
    const late = { ...deps(store, 'mexericabot'), now: () => new Date(T0.getTime() + 11 * 60_000) }

    expect(await finishConnection(late, state, 'the-code')).toBe('expired')
  })
})

type FakeX = {
  mentions: AckDeps['x']['mentions']
  like: AckDeps['x']['like']
  reply: AckDeps['x']['reply']
  calls: string[]
}

function fakeX(overrides: Partial<FakeX> = {}): FakeX {
  const calls: string[] = []

  return {
    calls,
    mentions: async () => {
      calls.push('mentions')

      return [
        {
          id: MENTION,
          text: '@ana @mexericabot salva isso https://t.co/abc',
          lang: 'pt',
          repliedTo: POST,
        },
      ]
    },
    like: async (_t, _b, post) => {
      calls.push(`like:${post}`)
    },
    reply: async (_t, text, to) => {
      calls.push(`reply:${to}:${text}`)

      return '999'
    },
    ...overrides,
  }
}

function memoryAcks() {
  const rows = new Map<string, AckRow>()
  const store: AckStore & { rows: Map<string, AckRow> } = {
    rows,
    countSince: async (since, userId) =>
      [...rows.values()].filter((r) => r.createdAt >= since && (!userId || r.userId === userId))
        .length,
    async insert(row) {
      if (rows.has(row._id)) return false
      rows.set(row._id, { ...row })

      return true
    },
    async claimMention(id, mentionId) {
      if ([...rows.values()].some((r) => r.mentionId === mentionId)) return false
      const row = rows.get(id)

      if (!row || row.mentionId) return false
      row.mentionId = mentionId

      return true
    },
    async finish(id, status, extra) {
      Object.assign(rows.get(id)!, extra, { status })
    },
  }

  return store
}

function ackDeps(over: Partial<AckDeps> & { x?: FakeX } = {}) {
  const timers: { run: () => void; ms: number }[] = []
  const gate: AckGate = { pausedUntil: 0, likesOff: false, creditsAlertedAt: 0 }
  const deps: AckDeps = {
    enabled: () => true,
    limits: { perUserPerHour: 10, perUserPerDay: 30, globalPerHour: 100 },
    like: true,
    store: memoryAcks(),
    gate,
    access: async () => ({ token: 'access-1', botUserId: '42', version: 1 }),
    expireAccess: async () => {},
    x: fakeX(),
    saved: async () => true,
    schedule: (run, ms) => timers.push({ run, ms }),
    now: () => T0,
    ...over,
  }

  return { deps, timers }
}

const request = (userId = USER, postId = POST) => ({
  userId,
  teamId: TEAM,
  sessionId: 'sess-1',
  postId,
  replyText: '@mexericabot salva isso',
  locale: 'pt-BR',
})

const rowOf = (deps: AckDeps, userId = USER) =>
  (deps.store as ReturnType<typeof memoryAcks>).rows.get(ackId(POST, userId))!

describe('answer request', () => {
  test('off, duplicate and scheduled', async () => {
    const off = ackDeps({ enabled: () => false })

    expect(await requestAck(off.deps, request())).toBe('off')
    const { deps, timers } = ackDeps()

    expect(await requestAck(deps, request())).toBe('scheduled')
    expect(timers[0]?.ms).toBe(15_000)
    expect(await requestAck(deps, request())).toBe('duplicate')
  })

  test('limits each person and the whole server', async () => {
    const { deps } = ackDeps({ limits: { perUserPerHour: 2, perUserPerDay: 30, globalPerHour: 3 } })

    expect(await requestAck(deps, request(USER, '1'))).toBe('scheduled')
    expect(await requestAck(deps, request(USER, '2'))).toBe('scheduled')
    expect(await requestAck(deps, request(USER, '3'))).toBe('limited')
    expect(await requestAck(deps, request(OTHER, '4'))).toBe('scheduled')
    expect(await requestAck(deps, request(OTHER, '5'))).toBe('limited')
  })

  test('nothing is asked of X while it holds the bot back', async () => {
    const { deps } = ackDeps()

    deps.gate.pausedUntil = T0.getTime() + 60_000
    expect(await requestAck(deps, request())).toBe('paused')
  })
})

describe('answer job', () => {
  async function run(deps: AckDeps, timers: { run: () => void; ms: number }[]) {
    await requestAck(deps, request())
    for (let i = 0; i < timers.length; i++) {
      await runAck(deps, rowOf(deps), i)
    }
  }

  test('likes the saved post and answers the mention in the person’s language', async () => {
    const x = fakeX()
    const { deps, timers } = ackDeps({ x })

    await run(deps, timers)
    expect(x.calls[0]).toBe('mentions')
    expect(x.calls[1]).toBe(`like:${POST}`)
    expect(x.calls[2]).toMatch(new RegExp(`^reply:${MENTION}:.*Mexerica ✅$`))
    expect(x.calls[2]).toMatch(/Salvo|Guardado|Prontinho|Feito|Anotado/)
    expect(rowOf(deps)).toMatchObject({
      status: 'answered',
      replyId: '999',
      liked: true,
      mentionId: MENTION,
    })
  })

  test('waits for the save to land, then gives up quietly', async () => {
    const x = fakeX()
    const { deps, timers } = ackDeps({ x, saved: async () => false })

    await requestAck(deps, request())
    await runAck(deps, rowOf(deps), 0)
    await runAck(deps, rowOf(deps), 1)
    expect(timers.map((t) => t.ms)).toEqual([15_000, 30_000, 75_000])
    await runAck(deps, rowOf(deps), 2)
    expect(rowOf(deps).status).toBe('not_saved')
    expect(x.calls).toEqual([])
  })

  test('never answers a mention it cannot match to the save', async () => {
    const x = fakeX({
      mentions: async () => [
        { id: MENTION, text: '@mexericabot something else', repliedTo: POST },
        { id: '5', text: '@mexericabot salva isso', repliedTo: '123' },
      ],
    })
    const { deps, timers } = ackDeps({ x })

    await requestAck(deps, request())
    for (let i = 0; i < 3; i++) await runAck(deps, rowOf(deps), i)
    expect(rowOf(deps).status).toBe('no_mention')
    expect(timers).toHaveLength(3)
  })

  test('one mention gets one answer', async () => {
    const x = fakeX()
    const { deps } = ackDeps({ x })

    await requestAck(deps, request(USER))
    await requestAck(deps, request(OTHER))
    await runAck(deps, rowOf(deps, USER), 0)
    await runAck(deps, rowOf(deps, OTHER), 0)
    expect(x.calls.filter((c) => c.startsWith('reply'))).toHaveLength(1)
    expect(rowOf(deps, OTHER).status).toBe('duplicate')
  })

  test('a 429 pauses every answer until X says so', async () => {
    const x = fakeX({
      mentions: () => Promise.reject(new XApiError('rate_limited', 429, T0.getTime() + 900_000)),
    })
    const { deps } = ackDeps({ x })

    await requestAck(deps, request())
    await runAck(deps, rowOf(deps), 0)
    expect(rowOf(deps).status).toBe('rate_limited')
    expect(deps.gate.pausedUntil).toBe(T0.getTime() + 900_000)
    expect(await requestAck(deps, request(OTHER))).toBe('paused')
  })

  test('no credits ends quietly and pauses for an hour', async () => {
    const x = fakeX({ reply: () => Promise.reject(new XApiError('credits', 402)) })
    const { deps } = ackDeps({ x })

    await requestAck(deps, request())
    await runAck(deps, rowOf(deps), 0)
    expect(rowOf(deps).status).toBe('no_credits')
    expect(deps.gate.pausedUntil).toBe(T0.getTime() + 3_600_000)
  })

  test('a like X refuses still answers, and likes stop being asked', async () => {
    const x = fakeX({ like: () => Promise.reject(new XApiError('forbidden', 403)) })
    const { deps } = ackDeps({ x })

    await requestAck(deps, request())
    await runAck(deps, rowOf(deps), 0)
    expect(rowOf(deps)).toMatchObject({ status: 'answered', liked: false })
    expect(deps.gate.likesOff).toBe(true)
  })

  test('a text X calls duplicate is said another way', async () => {
    const texts: string[] = []
    const x = fakeX({
      reply: async (_t, text) => {
        texts.push(text)
        if (texts.length === 1) throw new XApiError('duplicate', 403)

        return '1000'
      },
    })
    const { deps } = ackDeps({ x })

    await requestAck(deps, request())
    await runAck(deps, rowOf(deps), 0)
    expect(texts).toHaveLength(2)
    expect(texts[0]).not.toBe(texts[1])
    expect(rowOf(deps).status).toBe('answered')
  })

  test('without a connected bot nothing goes to X', async () => {
    const x = fakeX()
    const { deps } = ackDeps({ x, access: async () => null })

    await requestAck(deps, request())
    await runAck(deps, rowOf(deps), 0)
    expect(rowOf(deps).status).toBe('not_connected' satisfies AckStatus)
    expect(x.calls).toEqual([])
  })

  test('an expired token is dropped so the next call refreshes', async () => {
    const expired: number[] = []
    const x = fakeX({ mentions: () => Promise.reject(new XApiError('auth', 401)) })
    const { deps } = ackDeps({
      x,
      expireAccess: async (v) => {
        expired.push(v)
      },
    })

    await requestAck(deps, request())
    await runAck(deps, rowOf(deps), 0)
    expect(expired).toEqual([1])
    expect(rowOf(deps).status).toBe('failed')
  })
})

describe('matching and words', () => {
  test('finds the person’s reply despite handles, links and spacing', () => {
    expect(
      findMention(
        [{ id: '9', text: '@ana  @mexericabot   Salva isso! https://t.co/x', repliedTo: POST }],
        POST,
        '@mexericabot salva isso!',
      )?.id,
    ).toBe('9')
  })

  test('answers in Portuguese or English', () => {
    expect(ackLanguage('pt', 'en')).toBe('pt')
    expect(ackLanguage('en', 'pt-BR')).toBe('en')
    expect(ackLanguage('und', 'pt-BR')).toBe('pt')
    expect(ackLanguage(undefined, undefined)).toBe('en')
    expect(ackTexts('en', 'a').every((text) => text.includes('Mexerica'))).toBe(true)
  })
})

describe('routes', () => {
  function app(over: Partial<XBotRouteDeps> = {}) {
    const requests: unknown[] = []
    const hono = new Hono()
    const { deps } = ackDeps()

    hono.onError(errorHandler)
    hono.route(
      '/mexerica/x-bot',
      createXBotRoutes(requireAuth, {
        configured: () => true,
        tokens: () => memoryTokens(connectedRow(new Date(T0.getTime() + 3_600_000))),
        acks: () => ({
          ...deps,
          store: {
            ...deps.store,
            insert: async (row) => {
              requests.push(row)

              return true
            },
          },
        }),
        connect: () => {
          throw new Error('not used')
        },
        membership: async (userId, teamId) => userId === USER && teamId === TEAM,
        ...over,
      }),
    )

    return { hono, requests }
  }

  const post = (hono: Hono, token: string, body: unknown) =>
    hono.request('/mexerica/x-bot/acks', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })

  const body = {
    teamId: TEAM,
    sessionId: 'sess-1',
    postUrl: `https://x.com/ana/status/${POST}`,
    replyText: '@mexericabot salva isso',
    locale: 'pt-BR',
  }

  test('announces the answer only when the bot is connected', async () => {
    expect(await xBotCapabilities({ configured: () => false } as never)).toEqual({})
    const { hono } = app({ tokens: () => memoryTokens(null) })
    const res = await hono.request('/mexerica/x-bot/capabilities', {
      headers: { authorization: 'Bearer token-a' },
    })

    expect(await res.json()).toEqual({})
    const on = await app().hono.request('/mexerica/x-bot/capabilities', {
      headers: { authorization: 'Bearer token-a' },
    })

    expect(await on.json()).toEqual({ xBotAcks: true })
  })

  test('a signed-in member asks; strangers and loose posts do not', async () => {
    const { hono, requests } = app()

    expect((await hono.request('/mexerica/x-bot/acks', { method: 'POST' })).status).toBe(401)
    expect((await post(hono, 'token-b', body)).status).toBe(403)
    expect(
      (await post(hono, 'token-a', { ...body, postUrl: 'https://evil.example/status/1' })).status,
    ).toBe(400)
    const ok = await post(hono, 'token-a', body)

    expect(ok.status).toBe(202)
    expect(await ok.json()).toEqual({ status: 'scheduled' })
    expect(requests).toMatchObject([{ userId: USER, postId: POST, teamId: TEAM }])
  })

  test('a broken X side never fails the request', async () => {
    const { hono } = app({
      acks: () => {
        throw new Error('boom')
      },
    })

    expect((await post(hono, 'token-a', body)).status).toBe(202)
  })

  test('the callback without a valid start says so', async () => {
    const { hono } = app()
    const res = await hono.request('/mexerica/x-bot/oauth/callback?error=access_denied&state=s')

    expect(res.status).toBe(400)
    expect(await res.text()).toContain('Não deu certo')
  })
})
