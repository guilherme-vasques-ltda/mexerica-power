// The @mexericabot answer on X against a simulated X (MEP-1071): the API client, the token
// rotation, the one-time connection, the answer job and the routes the extension calls.
import { randomBytes } from 'node:crypto'

import { describe, expect, test } from 'bun:test'

import { Hono } from 'hono'

import { AppError, errorHandler } from '@/lib/errors'
import { requireAdmin } from '@/routes/admin/auth'

import { sessionSealKeys } from '../whatsapp/session-crypto'
import { ackId, findMention, requestAck, runAck } from './acks'
import { ACCESS_CONTEXT, botAccess, REFRESH_CONTEXT, sealTokens } from './bot-access'
import {
  claimBotTicket,
  claimLink,
  finishConnection,
  hashBinding,
  startBotConnection,
  startBotTicket,
  startLink,
} from './connect'
import { createXBotRoutes, xBotAdminRoutes, xBotCapabilities } from './routes'
import { WEB_ADMIN_FRESH_MS, WEB_SESSION_COOKIE, webAdminCheck } from './web-admin'
import { ackLanguage, ackTexts } from './words'
import { authorizeUrl, botScopes, classify, LINK_SCOPES, XApiError, xClient } from './x-api'

import type { AckDeps, AckGate, AckRow, AckStatus, AckStore } from './acks'
import type { XLink, XLinkStore } from './links'
import type { XBotRouteDeps } from './routes'
import type { AuthVariables } from '@/lib/identity/request-variables'
import type { MiddlewareHandler } from 'hono'
import type { BotTokenRow, BotTokenStore, PendingConnection } from './token-store'
import type { XMention } from './x-api'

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

const SIGNED_IN: Record<string, string> = {
  'Bearer token-a': USER,
  'Bearer token-b': OTHER,
  'Bearer cli-a': USER,
}

/** The app's sign-in, as the routes receive it: a known bearer sets the person, else 401. */
const requireAuth: MiddlewareHandler<{ Variables: AuthVariables }> = async (c, next) => {
  const header = c.req.header('authorization') ?? ''
  const userId = SIGNED_IN[header]

  if (!userId) throw new AppError(401, 'unauthorized', 'Sign in')
  c.set('userId', userId)
  if (header.startsWith('Bearer cli-')) c.set('cliToken', { kind: 'personal' } as never)
  else c.set('sessionId', `session-${userId}`)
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
    async claimPending(state, purpose, bindingHash, now) {
      const p = pending.get(state)
      const kind = p?.purpose === purpose && (purpose === 'link' || p.ticket === true)

      if (!p || !kind || p.bindingHash || p.expiresAt <= now) return null
      p.bindingHash = bindingHash

      return p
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
        scopes: botScopes(false),
      }),
    )

    expect(url.origin + url.pathname).toBe('https://x.com/i/oauth2/authorize')
    expect(url.searchParams.get('scope')).toBe('tweet.read tweet.write users.read offline.access')
    expect(botScopes(true)).toContain('like.write')
    expect(LINK_SCOPES).toEqual(['tweet.read', 'users.read'])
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

function memoryLinks(initial: XLink[] = []) {
  const links = new Map(initial.map((link) => [link._id, link]))
  const store: XLinkStore & { links: Map<string, XLink> } = {
    links,
    get: async (userId) => links.get(userId) ?? null,
    async save(link) {
      if ([...links.values()].some((l) => l.xUserId === link.xUserId && l._id !== link._id))
        return false
      links.set(link._id, link)

      return true
    },
    async remove(userId) {
      links.delete(userId)
    },
  }

  return store
}

const MINE = 'mine-1'

function connectDeps(store: BotTokenStore, username: string, over: Record<string, unknown> = {}) {
  return {
    store,
    links: memoryLinks(),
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
    like: false,
    now: () => T0,
    ...over,
  }
}

const asAdmin = (id: string | null) => () => Promise.resolve(id)

describe('the bot connection', () => {
  test('a ticket from the admin panel opens once, for the bot only, and needs an admin at the end', async () => {
    const store = memoryTokens()
    const deps = connectDeps(store, 'mexericabot')
    const ticket = await startBotTicket(deps, USER)

    expect(await claimLink(deps, ticket)).toBeNull()
    const claimed = (await claimBotTicket(deps, ticket))!

    expect(new URL(claimed.authorizeUrl).searchParams.get('state')).toBe(ticket)
    expect(await claimBotTicket(deps, ticket)).toBeNull()
    const finish = (isAdmin: boolean) =>
      finishConnection(deps, {
        state: ticket,
        code: 'the-code',
        binding: claimed.binding,
        adminUserId: asAdmin(null),
        isAdmin: async (id) => isAdmin && id === USER,
      })

    expect(await finish(false)).toBe('not_admin')
    const again = await startBotTicket(deps, USER)
    const second = (await claimBotTicket(deps, again))!

    expect(
      await finishConnection(deps, {
        state: again,
        code: 'the-code',
        binding: second.binding,
        adminUserId: asAdmin(null),
        isAdmin: async (id) => id === USER,
      }),
    ).toBe('connected')
    expect(store.row()).toMatchObject({ status: 'connected', connectedBy: USER })
  })

  test('a ticket is short, and other starts are not tickets', async () => {
    const store = memoryTokens()
    const deps = connectDeps(store, 'mexericabot')
    const ticket = await startBotTicket(deps, USER)
    const late = { ...deps, now: () => new Date(T0.getTime() + 5 * 60_000 + 1) }

    expect(await claimBotTicket(late, ticket)).toBeNull()
    expect(await claimBotTicket(deps, await startLink(deps, USER))).toBeNull()
    const posted = await startBotConnection(deps, USER)

    expect(
      await claimBotTicket(deps, new URL(posted.authorizeUrl).searchParams.get('state')!),
    ).toBeNull()
  })

  test('keeps the bot account, sealed, for the admin who started it in this browser', async () => {
    const store = memoryTokens()
    const deps = connectDeps(store, 'MexericaBot')
    const { authorizeUrl: url, binding } = await startBotConnection(deps, USER)
    const state = new URL(url).searchParams.get('state')!

    expect(new URL(url).searchParams.get('scope')).not.toContain('like')
    expect(
      await finishConnection(deps, {
        state,
        code: 'the-code',
        binding,
        adminUserId: asAdmin(USER),
        isAdmin: async () => true,
      }),
    ).toBe('connected')
    expect(store.row()).toMatchObject({ status: 'connected', botUserId: '42', connectedBy: USER })
    expect(JSON.stringify(store.row())).not.toContain('plain-refresh-token-one')
    expect(
      await finishConnection(deps, {
        state,
        code: 'the-code',
        binding,
        adminUserId: asAdmin(USER),
        isAdmin: async () => true,
      }),
    ).toBe('expired')
  })

  test('a return in another browser, or without the admin session, is refused', async () => {
    const store = memoryTokens()
    const deps = connectDeps(store, 'mexericabot')
    const first = await startBotConnection(deps, USER)
    const second = await startBotConnection(deps, USER)
    const third = await startBotConnection(deps, USER)
    const stateOf = (url: string) => new URL(url).searchParams.get('state')!

    expect(
      await finishConnection(deps, {
        state: stateOf(first.authorizeUrl),
        code: 'the-code',
        adminUserId: asAdmin(USER),
        isAdmin: async () => true,
      }),
    ).toBe('other_browser')
    expect(
      await finishConnection(deps, {
        state: stateOf(second.authorizeUrl),
        code: 'the-code',
        binding: second.binding,
        adminUserId: asAdmin(null),
        isAdmin: async () => true,
      }),
    ).toBe('not_admin')
    expect(
      await finishConnection(deps, {
        state: stateOf(third.authorizeUrl),
        code: 'the-code',
        binding: third.binding,
        adminUserId: asAdmin(OTHER),
        isAdmin: async () => true,
      }),
    ).toBe('not_admin')
    expect(store.row()).toBeNull()
  })

  test('refuses another account, by handle or by permanent id', async () => {
    const store = memoryTokens()

    for (const deps of [
      connectDeps(store, 'someone'),
      connectDeps(store, 'mexericabot', { botUserId: '777' }),
    ]) {
      const { authorizeUrl: url, binding } = await startBotConnection(deps, USER)
      const state = new URL(url).searchParams.get('state')!

      expect(
        await finishConnection(deps, {
          state,
          code: 'the-code',
          binding,
          adminUserId: asAdmin(USER),
          isAdmin: async () => true,
        }),
      ).toBe('wrong_account')
    }
    expect(store.row()).toBeNull()
  })

  test('a start older than ten minutes is gone', async () => {
    const store = memoryTokens()
    const { authorizeUrl: url, binding } = await startBotConnection(
      connectDeps(store, 'mexericabot'),
      USER,
    )
    const late = connectDeps(store, 'mexericabot', {
      now: () => new Date(T0.getTime() + 11 * 60_000),
    })

    expect(
      await finishConnection(late, {
        state: new URL(url).searchParams.get('state')!,
        code: 'the-code',
        binding,
        adminUserId: asAdmin(USER),
        isAdmin: async () => true,
      }),
    ).toBe('expired')
  })
})

describe('linking a person’s X account', () => {
  test('the first browser to open the ticket owns it, and the link is the X account it signs in as', async () => {
    const store = memoryTokens()
    const deps = connectDeps(store, 'ana', {
      client: {
        exchangeCode: async () => ({
          accessToken: 'a',
          refreshToken: 'r',
          expiresAt: T0.getTime() + 1000,
        }),
        me: async () => ({ id: 'X-ANA', username: 'ana' }),
      },
    })
    const ticket = await startLink(deps, USER)
    const claimed = (await claimLink(deps, ticket))!

    expect(await claimLink(deps, ticket)).toBeNull()
    expect(new URL(claimed.authorizeUrl).searchParams.get('scope')).toBe('tweet.read users.read')
    expect(
      await finishConnection(deps, {
        state: ticket,
        code: 'c',
        binding: claimed.binding,
        adminUserId: asAdmin(null),
        isAdmin: async () => true,
      }),
    ).toBe('linked')
    expect(await deps.links.get(USER)).toMatchObject({ xUserId: 'X-ANA', username: 'ana' })
    expect(store.row()).toBeNull()
  })

  test('an X account linked to someone else stays theirs', async () => {
    const store = memoryTokens()
    const deps = connectDeps(store, 'ana', {
      links: memoryLinks([{ _id: OTHER, xUserId: 'X-ANA', username: 'ana', linkedAt: T0 }]),
      client: {
        exchangeCode: async () => ({ accessToken: 'a', refreshToken: 'r', expiresAt: 1 }),
        me: async () => ({ id: 'X-ANA', username: 'ana' }),
      },
    })
    const ticket = await startLink(deps, USER)
    const { binding } = (await claimLink(deps, ticket))!

    expect(
      await finishConnection(deps, {
        state: ticket,
        code: 'c',
        binding,
        adminUserId: asAdmin(null),
        isAdmin: async () => true,
      }),
    ).toBe('in_use')
  })

  test('the binding is a hash, never the cookie itself', () => {
    expect(hashBinding('abc')).not.toContain('abc')
  })
})

type FakeX = {
  mentions: AckDeps['x']['mentions']
  like: AckDeps['x']['like']
  reply: AckDeps['x']['reply']
  calls: string[]
}

const mention = (over: Partial<XMention> = {}): XMention => ({
  id: MENTION,
  text: '@ana @mexericabot salva isso https://t.co/abc',
  authorId: 'X-ANA',
  createdAt: T0.toISOString(),
  lang: 'pt',
  repliedTo: POST,
  ...over,
})

function fakeX(overrides: Partial<FakeX> = {}): FakeX {
  const calls: string[] = []

  return {
    calls,
    mentions: async () => {
      calls.push('mentions')

      return [mention()]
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
  const counts = new Map<string, number>()
  const store: AckStore & { rows: Map<string, AckRow>; counts: Map<string, number> } = {
    rows,
    counts,
    async reserve(buckets) {
      if (buckets.some((b) => (counts.get(b.id) ?? 0) >= b.limit)) return false
      for (const b of buckets) counts.set(b.id, (counts.get(b.id) ?? 0) + 1)

      return true
    },
    async release(ids) {
      for (const id of ids) counts.set(id, Math.max(0, (counts.get(id) ?? 0) - 1))
    },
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

const LINKED: Record<string, string> = { [USER]: 'X-ANA', [OTHER]: 'X-BIA' }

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
    linkedXUser: async (userId) => LINKED[userId] ?? null,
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
const used = (deps: AckDeps) =>
  [...(deps.store as ReturnType<typeof memoryAcks>).counts.values()].reduce((a, b) => a + b, 0)

describe('answer request', () => {
  test('off, not linked, duplicate and scheduled', async () => {
    const off = ackDeps({ enabled: () => false })

    expect(await requestAck(off.deps, request())).toBe('off')
    const { deps, timers } = ackDeps()

    expect(await requestAck(deps, request('64b5f1c2e4b0a1d2c3e4f599'))).toBe('not_linked')
    expect(used(deps)).toBe(0)
    expect(await requestAck(deps, request())).toBe('scheduled')
    expect(timers[0]?.ms).toBe(15_000)
    expect(rowOf(deps).xUserId).toBe('X-ANA')
    expect(await requestAck(deps, request())).toBe('duplicate')
    expect(used(deps)).toBe(3)
  })

  test('limits each person and the whole server', async () => {
    const { deps } = ackDeps({
      limits: { perUserPerHour: 2, perUserPerDay: 30, globalPerHour: 3 },
    })

    expect(await requestAck(deps, request(USER, '1'))).toBe('scheduled')
    expect(await requestAck(deps, request(USER, '2'))).toBe('scheduled')
    expect(await requestAck(deps, request(USER, '3'))).toBe('limited')
    expect(await requestAck(deps, request(OTHER, '4'))).toBe('scheduled')
    expect(await requestAck(deps, request(OTHER, '5'))).toBe('limited')
  })

  test('requests at the same time never pass the limit', async () => {
    const { deps } = ackDeps({
      limits: { perUserPerHour: 3, perUserPerDay: 30, globalPerHour: 100 },
    })
    const answers = await Promise.all(
      Array.from({ length: 10 }, (_, i) => requestAck(deps, request(USER, String(100 + i)))),
    )

    expect(answers.filter((a) => a === 'scheduled')).toHaveLength(3)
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

  test('likes the saved post and answers the person’s own mention in their language', async () => {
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
    expect(used(deps)).toBe(3)
  })

  test('waits for the save to land, then gives up quietly and gives the quota back', async () => {
    const x = fakeX()
    const { deps, timers } = ackDeps({ x, saved: async () => false })

    await requestAck(deps, request())
    await runAck(deps, rowOf(deps), 0)
    await runAck(deps, rowOf(deps), 1)
    expect(timers.map((t) => t.ms)).toEqual([15_000, 30_000, 75_000])
    await runAck(deps, rowOf(deps), 2)
    expect(rowOf(deps).status).toBe('not_saved')
    expect(x.calls).toEqual([])
    expect(used(deps)).toBe(0)
  })

  test('never answers a mention someone else wrote, or one that is not about the save', async () => {
    const x = fakeX({
      mentions: async () => [
        mention({ authorId: 'X-STRANGER' }),
        mention({ id: '6', text: '@mexericabot something else' }),
        mention({ id: '5', repliedTo: '123' }),
        mention({ id: '7', createdAt: new Date(T0.getTime() - 60 * 60_000).toISOString() }),
      ],
    })
    const { deps, timers } = ackDeps({ x })

    await requestAck(deps, request())
    for (let i = 0; i < 3; i++) await runAck(deps, rowOf(deps), i)
    expect(rowOf(deps).status).toBe('no_mention')
    expect(timers).toHaveLength(3)
    expect(x.calls.filter((c) => c.startsWith('reply'))).toHaveLength(0)
    expect(used(deps)).toBe(0)
  })

  test('two matching mentions are ambiguous and get nothing', async () => {
    const x = fakeX({ mentions: async () => [mention(), mention({ id: '1870000000000000051' })] })
    const { deps } = ackDeps({ x })

    await requestAck(deps, request())
    await runAck(deps, rowOf(deps), 0)
    expect(rowOf(deps).status).toBe('ambiguous')
    expect(x.calls.filter((c) => c.startsWith('reply'))).toHaveLength(0)
  })

  test('one mention gets one answer', async () => {
    const x = fakeX()
    const { deps } = ackDeps({ x, linkedXUser: async () => 'X-ANA' })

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
    expect(used(deps)).toBe(0)
  })

  test('no credits ends quietly, pauses for an hour and gives the quota back', async () => {
    const x = fakeX({ reply: () => Promise.reject(new XApiError('credits', 402)) })
    const { deps } = ackDeps({ x })

    await requestAck(deps, request())
    await runAck(deps, rowOf(deps), 0)
    expect(rowOf(deps).status).toBe('no_credits')
    expect(deps.gate.pausedUntil).toBe(T0.getTime() + 3_600_000)
    expect(used(deps)).toBe(0)
  })

  test('a reply lost on the way keeps its quota, in case X took it', async () => {
    const x = fakeX({ reply: () => Promise.reject(new Error('socket hang up')) })
    const { deps } = ackDeps({ x })

    await requestAck(deps, request())
    await runAck(deps, rowOf(deps), 0)
    expect(rowOf(deps).status).toBe('failed')
    expect(used(deps)).toBe(3)
  })

  test('a like X refuses still answers, and likes stop being asked', async () => {
    const x = fakeX({ like: () => Promise.reject(new XApiError('forbidden', 403)) })
    const { deps } = ackDeps({ x })

    await requestAck(deps, request())
    await runAck(deps, rowOf(deps), 0)
    expect(rowOf(deps)).toMatchObject({ status: 'answered', liked: false })
    expect(deps.gate.likesOff).toBe(true)
  })

  test('with likes off, nothing is liked', async () => {
    const x = fakeX()
    const { deps } = ackDeps({ x, like: false })

    await requestAck(deps, request())
    await runAck(deps, rowOf(deps), 0)
    expect(x.calls.some((c) => c.startsWith('like'))).toBe(false)
    expect(rowOf(deps).status).toBe('answered')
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
    const found = findMention(
      [mention({ id: '9', text: '@ana  @mexericabot   Salva isso! https://t.co/x' })],
      { xUserId: 'X-ANA', postId: POST, replyText: '@mexericabot salva isso!', createdAt: T0 },
    )

    expect(found).toMatchObject({ id: '9' })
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
  function app(
    over: Partial<XBotRouteDeps> = {},
    admin: string | null = null,
    webAdmin: string | null = null,
  ) {
    const requests: unknown[] = []
    const hono = new Hono()
    const { deps } = ackDeps()
    const tokens = memoryTokens(connectedRow(new Date(T0.getTime() + 3_600_000)))
    const links = memoryLinks()
    const connect = connectDeps(tokens, 'ana', {
      links,
      client: {
        exchangeCode: async () => ({ accessToken: 'a', refreshToken: 'r', expiresAt: 1 }),
        me: async () => ({ id: 'X-ANA', username: 'ana' }),
      },
    })

    hono.onError(errorHandler)
    hono.route(
      '/mexerica/x-bot',
      createXBotRoutes(
        {
          requireAuth,
          adminOf: async () => admin,
          webAdminOf: async () => webAdmin,
          isAdmin: async (id) => id === USER,
        },
        {
          configured: () => true,
          tokens: () => tokens,
          links: () => links,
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
          connect: () => connect,
          membership: async (userId, teamId) => userId === USER && teamId === TEAM,
          origin: () => 'https://api.example',
          ...over,
        },
      ),
    )

    return { hono, requests, links }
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

  test('a signed-in member asks; tokens, strangers and loose posts do not', async () => {
    const { hono, requests } = app()

    expect((await hono.request('/mexerica/x-bot/acks', { method: 'POST' })).status).toBe(401)
    expect((await post(hono, 'cli-a', body)).status).toBe(403)
    expect((await post(hono, 'token-b', body)).status).toBe(403)
    expect(
      (await post(hono, 'token-a', { ...body, postUrl: 'https://evil.example/status/1' })).status,
    ).toBe(400)
    const ok = await post(hono, 'token-a', body)

    expect(ok.status).toBe(202)
    expect(await ok.json()).toEqual({ status: 'scheduled' })
    expect(requests).toMatchObject([{ userId: USER, postId: POST, xUserId: 'X-ANA' }])
  })

  test('a broken X side never fails the request', async () => {
    const { hono } = app({
      acks: () => {
        throw new Error('boom')
      },
    })

    expect((await post(hono, 'token-a', body)).status).toBe(202)
  })

  test('a person links their X account through a ticket their browser claims', async () => {
    const { hono, links } = app()
    const auth = { authorization: 'Bearer token-a' }

    expect(
      (
        await hono.request('/mexerica/x-bot/link', {
          method: 'POST',
          headers: { authorization: 'Bearer cli-a' },
        })
      ).status,
    ).toBe(403)
    const started = await hono.request('/mexerica/x-bot/link', { method: 'POST', headers: auth })
    const { startUrl } = (await started.json()) as { startUrl: string }
    const ticket = new URL(startUrl).searchParams.get('ticket')!

    expect(startUrl.startsWith('https://api.example/mexerica/x-bot/link/start?ticket=')).toBe(true)
    const opened = await hono.request(`/mexerica/x-bot/link/start?ticket=${ticket}`)
    const cookie = opened.headers.get('set-cookie')!

    expect(opened.status).toBe(302)
    expect(cookie).toContain('HttpOnly')
    expect(cookie).toContain('Path=/mexerica/x-bot/oauth')
    expect((await hono.request(`/mexerica/x-bot/link/start?ticket=${ticket}`)).status).toBe(400)
    const elsewhere = await hono.request(`/mexerica/x-bot/oauth/callback?state=${ticket}&code=c`)

    expect(await elsewhere.text()).toContain('Outro navegador')
    expect(links.links.size).toBe(0)
  })

  test('the callback finishes the link in the browser that started it', async () => {
    const { hono, links } = app()
    const started = await hono.request('/mexerica/x-bot/link', {
      method: 'POST',
      headers: { authorization: 'Bearer token-a' },
    })
    const ticket = new URL(
      ((await started.json()) as { startUrl: string }).startUrl,
    ).searchParams.get('ticket')!
    const opened = await hono.request(`/mexerica/x-bot/link/start?ticket=${ticket}`)
    const cookie = opened.headers.get('set-cookie')!.split(';')[0]!
    const done = await hono.request(`/mexerica/x-bot/oauth/callback?state=${ticket}&code=c`, {
      headers: { cookie },
    })

    expect(done.status).toBe(200)
    expect(links.links.get(USER)).toMatchObject({ xUserId: 'X-ANA' })
    const status = await hono.request('/mexerica/x-bot/link', {
      headers: { authorization: 'Bearer token-a' },
    })

    expect(await status.json()).toEqual({ linked: true, username: 'ana' })
  })

  test('the callback without a valid start says so', async () => {
    const { hono } = app()
    const res = await hono.request('/mexerica/x-bot/oauth/callback?error=access_denied&state=s')

    expect(res.status).toBe(400)
    expect(await res.text()).toContain('Não deu certo')
  })

  test('the admin starts the bot connection with a POST that ties it to their browser', async () => {
    const tokens = memoryTokens()
    const connect = connectDeps(tokens, 'mexericabot')
    const admin = new Hono<{ Variables: { adminUserId?: string } }>()

    admin.use('*', async (c, next) => {
      c.set('adminUserId', USER)
      await next()
    })
    admin.route(
      '/',
      xBotAdminRoutes({
        configured: () => true,
        tokens: () => tokens,
        connect: () => connect,
      } as never),
    )
    const form = await admin.request('/mexerica/x-bot/connect')

    expect(await form.text()).toContain('method="post"')
    expect(form.headers.get('set-cookie')).toBeNull()
    const started = await admin.request('/mexerica/x-bot/connect', { method: 'POST' })

    expect(started.status).toBe(303)
    expect(started.headers.get('location')).toStartWith('https://x.com/i/oauth2/authorize')
    expect(started.headers.get('set-cookie')).toContain('Path=/mexerica/x-bot/oauth')
  })
  test('a recent web sign-in of an admin opens only the bot connection pages', async () => {
    const out = app({}, null, null)
    const refused = await out.hono.request('/mexerica/x-bot/admin/connect')

    expect(refused.status).toBe(401)
    expect(await refused.text()).toContain('/auth/social/login')
    const { hono } = app({}, null, USER)
    const status = await hono.request('/mexerica/x-bot/admin')

    expect(status.status).toBe(200)
    expect(await status.json()).toMatchObject({ configured: true, status: 'connected' })
    expect(await (await hono.request('/mexerica/x-bot/admin/connect')).text()).toContain(
      'method="post"',
    )
  })

  test('the web start needs a POST from its own page', async () => {
    const { hono } = app({}, null, USER)

    for (const site of [undefined, 'cross-site', 'same-site', 'none']) {
      const res = await hono.request('/mexerica/x-bot/admin/connect', {
        method: 'POST',
        headers: site ? { 'sec-fetch-site': site } : {},
      })

      expect(res.status).toBe(403)
    }
  })

  test('the bot connects from a web sign-in, finishing in the same browser and admin', async () => {
    const tokens = memoryTokens()
    const connect = connectDeps(tokens, 'mexericabot')
    const shared = { tokens: () => tokens, connect: () => connect }
    const start = async (who: string) => {
      const res = await app(shared, null, who).hono.request('/mexerica/x-bot/admin/connect', {
        method: 'POST',
        headers: { 'sec-fetch-site': 'same-origin' },
      })

      return {
        state: new URL(res.headers.get('location')!).searchParams.get('state')!,
        cookie: res.headers.get('set-cookie')!.split(';')[0]!,
      }
    }
    const finish = async (who: string, started: { state: string; cookie: string }) =>
      await (
        await app(shared, null, who).hono.request(
          `/mexerica/x-bot/oauth/callback?state=${encodeURIComponent(started.state)}&code=the-code`,
          { headers: { cookie: started.cookie } },
        )
      ).text()

    expect(await finish(OTHER, await start(USER))).toContain('Sem permissão')
    expect(await finish(USER, await start(USER))).toContain('Conta conectada')
    expect((await tokens.read())?.username).toBe('mexericabot')
  })
})

describe('the admin panel ticket', () => {
  test('the panel gets a one-time link; the browser that opens it first connects the bot', async () => {
    const tokens = memoryTokens()
    const connect = connectDeps(tokens, 'mexericabot')
    const panel = new Hono<{ Variables: { adminUserId?: string } }>()
    const deps = {
      configured: () => true,
      tokens: () => tokens,
      connect: () => connect,
      origin: () => 'https://api.example',
    } as never

    panel.use('*', async (c, next) => {
      c.set('adminUserId', USER)
      await next()
    })
    panel.route('/', xBotAdminRoutes(deps))
    const issued = await panel.request('/mexerica/x-bot/connect-ticket', { method: 'POST' })
    const { startUrl } = (await issued.json()) as { startUrl: string }

    expect(startUrl).toStartWith('https://api.example/mexerica/x-bot/connect/start?ticket=')
    const browser = new Hono()

    browser.route(
      '/mexerica/x-bot',
      createXBotRoutes(
        {
          requireAuth,
          adminOf: async () => null,
          webAdminOf: async () => null,
          isAdmin: async (id) => id === USER,
        },
        { ...(deps as object), links: () => connect.links } as never,
      ),
    )
    const path = startUrl.replace('https://api.example', '')
    const opened = await browser.request(path)

    expect(opened.status).toBe(302)
    expect(opened.headers.get('location')).toStartWith('https://x.com/i/oauth2/authorize')
    expect((await browser.request(path)).status).toBe(400)
    const state = new URL(opened.headers.get('location')!).searchParams.get('state')!
    const back = await browser.request(
      `/mexerica/x-bot/oauth/callback?state=${encodeURIComponent(state)}&code=the-code`,
      { headers: { cookie: opened.headers.get('set-cookie')!.split(';')[0]! } },
    )

    expect(await back.text()).toContain('Conta conectada')
  })
})

describe('web admin sign-in', () => {
  const TOKEN = 'nus_web-session-token'
  const request = (cookie?: string) =>
    new Hono()
      .get('/', async (c) => c.text(String(await check(c))))
      .request('/', {
        headers: cookie ? { cookie } : {},
      })
  let check = webAdminCheck()

  function deps(over: Partial<Parameters<typeof webAdminCheck>[0]> = {}) {
    return {
      adminTeamId: () => TEAM,
      sessionStart: async (token: string) =>
        token === TOKEN ? { userId: USER, createdAt: new Date(T0.getTime() - 60_000) } : null,
      sessionUser: async (token: string) => (token === TOKEN ? USER : null),
      mfaOn: async () => false,
      isMember: async (userId: string, teamId: string) => userId === USER && teamId === TEAM,
      now: () => T0.getTime(),
      ...over,
    }
  }

  const answer = async (
    over: Partial<Parameters<typeof webAdminCheck>[0]> = {},
    cookie?: string,
  ) => {
    check = webAdminCheck(deps(over))

    return await (await request(cookie ?? `${WEB_SESSION_COOKIE}=${TOKEN}`)).text()
  }

  test('a fresh web sign-in of an admin without two-step sign-in is the admin', async () => {
    expect(await answer()).toBe(USER)
  })

  test('anything short of that is nobody', async () => {
    expect(await answer({}, 'nuphos_token=' + TOKEN)).toBe('null')
    expect(await answer({ adminTeamId: () => undefined })).toBe('null')
    expect(
      await answer({
        sessionStart: async () => ({
          userId: USER,
          createdAt: new Date(T0.getTime() - WEB_ADMIN_FRESH_MS - 1),
        }),
      }),
    ).toBe('null')
    expect(
      await answer({
        sessionStart: async () => ({ userId: USER, createdAt: new Date(T0.getTime() + 60_000) }),
      }),
    ).toBe('null')
    expect(await answer({ sessionUser: async () => null })).toBe('null')
    expect(await answer({ sessionUser: async () => OTHER })).toBe('null')
    expect(await answer({ mfaOn: async () => true })).toBe('null')
    expect(await answer({ isMember: async () => false })).toBe('null')
  })

  test('the web sign-in still opens nothing else under /admin', async () => {
    const panel = new Hono()

    panel.onError(errorHandler)
    panel.use('*', requireAdmin)
    panel.get('/admin/session', (c) => c.text('in'))
    const res = await panel.request('/admin/session', {
      headers: { cookie: `${WEB_SESSION_COOKIE}=${TOKEN}` },
    })

    expect(res.status).toBe(401)
  })
})
