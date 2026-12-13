import { createHash, randomBytes } from 'node:crypto'

import { describe, expect, test } from 'bun:test'

import { createGestaoApp } from './app'
import { authorizeGestao } from './authorize'
import { CHANNEL_HEADERS, EMPTY_BODY_HASH, NonceMemory, channelText, signChannel } from './channel'
import { GESTAO_CAPABILITIES, readGestaoMe } from './contract'

import type { GestaoAuditEntry } from './audit'
import type { ActiveOperator } from './operators'
import type { LiveGestaoSession } from './sessions'

const KEY = randomBytes(32)
const NOW = new Date('2099-03-20T12:00:00Z')
const SETTINGS = { origin: 'https://panel.example.test', channelKeys: [KEY] }
const OWNER_TOKEN = randomBytes(32).toString('base64url')

function setup(
  options: {
    settings?: typeof SETTINGS | null
    recordFails?: boolean
    perMinute?: number
    sessions?: Record<string, LiveGestaoSession>
    grants?: Record<string, ActiveOperator>
  } = {},
) {
  const entries: GestaoAuditEntry[] = []
  const ended: string[] = []
  const sessions = options.sessions ?? {
    [OWNER_TOKEN]: { id: 's1', userId: 'u-owner', passkeyAt: NOW },
  }
  const grants = options.grants ?? {
    'u-owner': { id: 'op-owner', userId: 'u-owner', role: 'owner' },
  }
  const { app, unsigned } = createGestaoApp({
    settings: () => (options.settings === undefined ? SETTINGS : options.settings),
    authorize: (token, at) =>
      authorizeGestao(token, at, {
        findSession: (t) => Promise.resolve(t ? (sessions[t] ?? null) : null),
        findOperator: (userId) => Promise.resolve(grants[userId] ?? null),
      }),
    record: (entry) => {
      if (options.recordFails) return Promise.reject(new Error('write concern timeout'))
      entries.push(entry)

      return Promise.resolve()
    },
    endSession: (token) => {
      ended.push(token ?? '')

      return Promise.resolve(true)
    },
    nonces: new NonceMemory(),
    now: () => NOW,
    perMinute: options.perMinute,
  })

  return { app, unsigned, entries, ended }
}

function signedRequest(
  path: string,
  options: {
    method?: string
    body?: string
    session?: string
    key?: Buffer
    type?: string
    bodyHash?: string
  } = {},
) {
  const method = options.method ?? 'GET'
  const body = options.body ?? ''
  const bodyHash =
    options.bodyHash ?? (body ? createHash('sha256').update(body).digest('hex') : EMPTY_BODY_HASH)
  const fields = {
    method,
    target: path,
    timestamp: String(NOW.getTime()),
    nonce: randomBytes(16).toString('base64url'),
    bodyHash,
    session: options.session,
    clientIp: '203.0.113.7',
  }
  const headers: Record<string, string> = {
    [CHANNEL_HEADERS.timestamp]: fields.timestamp,
    [CHANNEL_HEADERS.nonce]: fields.nonce,
    [CHANNEL_HEADERS.bodyHash]: bodyHash,
    [CHANNEL_HEADERS.clientIp]: fields.clientIp,
    [CHANNEL_HEADERS.signature]: signChannel(options.key ?? KEY, channelText(fields)),
    ...(options.session ? { [CHANNEL_HEADERS.session]: options.session } : {}),
    ...(body ? { 'Content-Type': options.type ?? 'application/json' } : {}),
  }

  return new Request(`http://entry.internal${path}`, {
    method,
    headers,
    ...(body ? { body } : {}),
  })
}

describe('the private entry', () => {
  test('an operator with a session and a grant reads who they are, recorded first', async () => {
    const { app, entries } = setup()
    const response = await app.fetch(signedRequest('/v1/me', { session: OWNER_TOKEN }))
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(response.headers.get('X-Request-Id')).toBe(entries[0]!.correlationId)
    expect(body).toEqual({
      contract: 'v1',
      operator: { id: 'op-owner', role: 'owner' },
      capabilities: [...GESTAO_CAPABILITIES],
    })
    expect(readGestaoMe(body).capabilities).toEqual([...GESTAO_CAPABILITIES])
    expect(entries).toEqual([
      expect.objectContaining({ action: 'me.read', operatorId: 'op-owner', outcome: 'allowed' }),
    ])
  })

  test('anything not signed by the Worker is a 404 that touches neither the database nor the record', async () => {
    const { app, entries, unsigned } = setup()
    const plain = new Request('http://entry.internal/v1/me')
    const otherKey = signedRequest('/v1/me', { session: OWNER_TOKEN, key: randomBytes(32) })
    const replay = signedRequest('/v1/me', { session: OWNER_TOKEN })

    expect((await app.fetch(plain)).status).toBe(404)
    expect((await app.fetch(otherKey)).status).toBe(404)
    expect((await app.fetch(replay.clone() as Request)).status).toBe(200)
    expect((await app.fetch(replay)).status).toBe(404)
    expect(unsigned.count).toBe(3)
    expect(entries).toHaveLength(1)
  })

  test('with the entry on but not configured, everything is a 404', async () => {
    const { app } = setup({ settings: null })

    expect((await app.fetch(signedRequest('/v1/me', { session: OWNER_TOKEN }))).status).toBe(404)
  })

  test('only the closed list is served, without a query', async () => {
    const { app, entries } = setup()

    for (const [method, path] of [
      ['GET', '/v1/accounts'],
      ['GET', '/v1/me?x=1'],
      ['DELETE', '/v1/me'],
      ['GET', '/admin/session'],
      ['GET', '/v1/session/logout'],
    ] as const) {
      const response = await app.fetch(signedRequest(path, { method, session: OWNER_TOKEN }))

      expect(response.status).toBe(404)
    }
    expect(entries).toEqual([])
  })

  test('no session, an unknown one, or one whose account lost its grant is refused and recorded', async () => {
    const { app, entries } = setup({
      sessions: { [OWNER_TOKEN]: { id: 's1', userId: 'u-gone', passkeyAt: NOW } },
    })

    expect((await app.fetch(signedRequest('/v1/me'))).status).toBe(401)
    expect((await app.fetch(signedRequest('/v1/me', { session: 'x'.repeat(43) }))).status).toBe(401)
    expect((await app.fetch(signedRequest('/v1/me', { session: OWNER_TOKEN }))).status).toBe(403)
    expect(entries.map((entry) => [entry.outcome, entry.reason, entry.operatorId])).toEqual([
      ['refused', 'no-session', null],
      ['refused', 'no-session', null],
      ['refused', 'no-grant', null],
    ])
    expect(JSON.stringify(entries)).not.toContain(OWNER_TOKEN)
  })

  test('a grant revoked between two requests ends access on the second', async () => {
    const grants: Record<string, ActiveOperator> = {
      'u-owner': { id: 'op-owner', userId: 'u-owner', role: 'owner' },
    }
    const { app } = setup({ grants })

    expect((await app.fetch(signedRequest('/v1/me', { session: OWNER_TOKEN }))).status).toBe(200)
    delete grants['u-owner']
    expect((await app.fetch(signedRequest('/v1/me', { session: OWNER_TOKEN }))).status).toBe(403)
  })

  test('nothing is answered when the request cannot be recorded', async () => {
    const { app } = setup({ recordFails: true })
    const response = await app.fetch(signedRequest('/v1/me', { session: OWNER_TOKEN }))

    expect(response.status).toBe(503)
    expect(JSON.stringify(await response.json())).not.toContain('op-owner')
  })

  test('signing out ends the session; a body that is not JSON or not the signed one is refused', async () => {
    const { app, ended } = setup()
    const ok = await app.fetch(
      signedRequest('/v1/session/logout', { method: 'POST', body: '{}', session: OWNER_TOKEN }),
    )

    expect(ok.status).toBe(200)
    expect(await ok.json()).toEqual({ ended: true })
    expect(ended).toEqual([OWNER_TOKEN])
    const form = signedRequest('/v1/session/logout', {
      method: 'POST',
      body: 'a=1',
      type: 'application/x-www-form-urlencoded',
      session: OWNER_TOKEN,
    })

    expect((await app.fetch(form)).status).toBe(400)
    const swapped = signedRequest('/v1/session/logout', {
      method: 'POST',
      body: '{}',
      session: OWNER_TOKEN,
    })
    const tampered = new Request(swapped.url, {
      method: 'POST',
      headers: swapped.headers,
      body: '{"x":1}',
    })

    expect((await app.fetch(tampered)).status).toBe(400)
    expect(ended).toHaveLength(1)
  })

  test('an operator past the limit gets 429, recorded', async () => {
    const { app, entries } = setup({ perMinute: 2 })
    const statuses = []

    for (let i = 0; i < 3; i++)
      statuses.push((await app.fetch(signedRequest('/v1/me', { session: OWNER_TOKEN }))).status)
    expect(statuses).toEqual([200, 200, 429])
    expect(entries.at(-1)).toMatchObject({ outcome: 'refused', reason: 'rate-limited' })
  })

  test('the signed target is the one received: a path parsing would change is not served', async () => {
    const { app, entries } = setup()

    for (const path of ['/v1/./me', '/v1/x/../me', '/v1/%6De', '/v1//me'])
      expect((await app.fetch(signedRequest(path, { session: OWNER_TOKEN }))).status).toBe(404)
    expect(entries).toEqual([])
  })

  test('a read whose signed body is not empty is refused', async () => {
    const { app } = setup()
    const request = signedRequest('/v1/me', { session: OWNER_TOKEN, bodyHash: 'f'.repeat(64) })

    expect((await app.fetch(request)).status).toBe(400)
  })
})
