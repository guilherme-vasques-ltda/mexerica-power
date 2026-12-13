import { randomBytes } from 'node:crypto'

import { describe, expect, test } from 'bun:test'

import {
  CHANNEL_HEADERS,
  EMPTY_BODY_HASH,
  NonceMemory,
  bodyMatches,
  channelText,
  signChannel,
  verifyChannel,
} from './channel'

const KEY = randomBytes(32)
const OLD = randomBytes(32)
const NOW = Date.UTC(2099, 2, 20, 12)

function signed(
  overrides: Partial<{
    method: string
    target: string
    timestamp: string
    nonce: string
    bodyHash: string
    session: string
    clientIp: string
    key: Buffer
  }> = {},
) {
  const fields = {
    method: 'GET',
    target: '/v1/me',
    timestamp: String(NOW),
    nonce: randomBytes(16).toString('base64url'),
    bodyHash: EMPTY_BODY_HASH,
    session: 'session-token',
    clientIp: '203.0.113.7',
    ...overrides,
  }
  const headers: Record<string, string> = {
    [CHANNEL_HEADERS.timestamp]: fields.timestamp,
    [CHANNEL_HEADERS.nonce]: fields.nonce,
    [CHANNEL_HEADERS.bodyHash]: fields.bodyHash,
    [CHANNEL_HEADERS.session]: fields.session,
    [CHANNEL_HEADERS.clientIp]: fields.clientIp,
    [CHANNEL_HEADERS.signature]: signChannel(fields.key ?? KEY, channelText(fields)),
  }

  return { fields, headers }
}

const check = (
  request: { method?: string; target?: string; headers: Record<string, string> },
  nonces = new NonceMemory(),
  keys = [KEY],
  now = NOW,
) =>
  verifyChannel(
    {
      method: request.method ?? 'GET',
      target: request.target ?? '/v1/me',
      header: (name) => request.headers[name],
    },
    keys,
    nonces,
    now,
  )

describe('signed channel', () => {
  test("the Worker's request passes and hands on the signed session and address", () => {
    expect(check(signed())).toEqual({
      ok: true,
      bodyHash: EMPTY_BODY_HASH,
      session: 'session-token',
      clientIp: '203.0.113.7',
    })
  })

  test('the same request twice is refused the second time', () => {
    const nonces = new NonceMemory()
    const request = signed()

    expect(check(request, nonces).ok).toBe(true)
    expect(check(request, nonces)).toEqual({ ok: false, reason: 'replayed' })
  })

  test('another method, path, query, session or address breaks the signature', () => {
    const { headers } = signed()

    for (const changed of [
      { method: 'POST', headers },
      { target: '/v1/accounts', headers },
      { target: '/v1/me?x=1', headers },
      { headers: { ...headers, [CHANNEL_HEADERS.session]: 'stolen' } },
      { headers: { ...headers, [CHANNEL_HEADERS.clientIp]: '198.51.100.1' } },
      { headers: { ...headers, [CHANNEL_HEADERS.bodyHash]: 'f'.repeat(64) } },
    ])
      expect(check(changed)).toEqual({ ok: false, reason: 'bad-signature' })
  })

  test('a body other than the signed one is told apart', () => {
    const body = new TextEncoder().encode('{"email":"a@example.test"}')
    const { fields } = signed({
      method: 'POST',
      bodyHash: new Bun.CryptoHasher('sha256').update(body).digest('hex'),
    })

    expect(bodyMatches(body, fields.bodyHash)).toBe(true)
    expect(
      bodyMatches(new TextEncoder().encode('{"email":"b@example.test"}'), fields.bodyHash),
    ).toBe(false)
  })

  test('a request outside the time window is refused, either way', () => {
    expect(check(signed({ timestamp: String(NOW - 61_000) }))).toEqual({
      ok: false,
      reason: 'stale',
    })
    expect(check(signed({ timestamp: String(NOW + 61_000) }))).toEqual({
      ok: false,
      reason: 'stale',
    })
    expect(check(signed({ timestamp: String(NOW - 59_000) })).ok).toBe(true)
  })

  test('another key, a missing field or no key at all is refused', () => {
    expect(check(signed({ key: randomBytes(32) }))).toEqual({ ok: false, reason: 'bad-signature' })
    const { headers } = signed()

    for (const name of [
      CHANNEL_HEADERS.timestamp,
      CHANNEL_HEADERS.nonce,
      CHANNEL_HEADERS.bodyHash,
      CHANNEL_HEADERS.signature,
    ]) {
      const { [name]: _gone, ...rest } = headers

      expect(check({ headers: rest })).toEqual({ ok: false, reason: 'unsigned' })
    }
    expect(check(signed(), new NonceMemory(), [])).toEqual({ ok: false, reason: 'unsigned' })
  })

  test('while the key rotates, both the current and the previous one are accepted', () => {
    expect(check(signed({ key: OLD }), new NonceMemory(), [KEY, OLD]).ok).toBe(true)
    expect(check(signed({ key: OLD }), new NonceMemory(), [KEY])).toEqual({
      ok: false,
      reason: 'bad-signature',
    })
  })

  test('the nonce memory forgets what is past the window and never grows past its limit', () => {
    const nonces = new NonceMemory(2)

    expect(nonces.take('a'.repeat(22), NOW)).toBe(true)
    expect(nonces.take('b'.repeat(22), NOW)).toBe(true)
    expect(nonces.take('c'.repeat(22), NOW)).toBe(false)
    expect(nonces.take('c'.repeat(22), NOW + 121_000)).toBe(true)
    expect(nonces.take('a'.repeat(22), NOW + 121_000)).toBe(true)
  })

  test("the shared vector: the panel's Worker signs exactly this (contract v1, both sides)", () => {
    const key = Buffer.from(
      '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff',
      'hex',
    )
    const fields = {
      method: 'POST',
      target: '/v1/session/verify',
      timestamp: '4077000000000',
      nonce: 'AAAAAAAAAAAAAAAAAAAAAA',
      bodyHash: EMPTY_BODY_HASH,
      session: 'S'.repeat(43),
      clientIp: '203.0.113.7',
    }

    expect(signChannel(key, channelText(fields))).toBe(
      'a7c4e7a7265ef5f5a64ddb3e4bfb888dac9e01230a184eda483ed967af970bf3',
    )
  })
})
