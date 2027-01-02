import { randomBytes } from 'node:crypto'

import { describe, expect, test } from 'bun:test'

import { sha256Hex } from '@/mexerica/sha256-hex'

import { KEY, NOW, OWNER_TOKEN, setup, signedRequest } from './app-test-support'
import { CHANNEL_HEADERS, channelText, signChannel } from './channel'
import { termHmacFor } from './operations'

import type { GestaoAccountProfile } from './profiles'

const ID = '64b5f1c2e4b0a1d2c3e4f5ab'
const data = {
  account: () => Promise.resolve({ id: ID } as GestaoAccountProfile),
  list: () => Promise.resolve({ accounts: [], total: 0, nextCursor: null }),
  find: () => Promise.resolve(null),
  audit: () => Promise.resolve({ entries: [], nextCursor: null }),
}
const post = (path: string, body: unknown) =>
  signedRequest(path, { method: 'POST', body: JSON.stringify(body), session: OWNER_TOKEN })

describe('limits', () => {
  test('reads by id have their own, larger allowance; searches keep theirs', async () => {
    const { app } = setup({ data, searchesPer10Minutes: 1, readsPer10Minutes: 3 })
    const reads = []

    for (let i = 0; i < 4; i++)
      reads.push((await app.fetch(post('/v1/accounts/read', { id: ID }))).status)
    expect(reads).toEqual([200, 200, 200, 429])
    expect((await app.fetch(post('/v1/accounts/find', { email: 'a@example.com' }))).status).toBe(
      200,
    )
    expect((await app.fetch(post('/v1/accounts/find', { email: 'a@example.com' }))).status).toBe(
      429,
    )
  })
})

describe('filters', () => {
  test('a day that does not exist, or a period that ends before it starts, is refused', async () => {
    const { app } = setup({ data })

    for (const body of [
      { createdFrom: '2026-02-31' },
      { createdTo: '2026-04-31' },
      { createdFrom: '2099-03-02', createdTo: '2099-03-01' },
      { createdFrom: '2099-03-01', createdTo: '2099-03-01' },
    ])
      expect((await app.fetch(post('/v1/accounts/list', body))).status).toBe(400)
    expect(
      (await app.fetch(post('/v1/audit/read', { from: '2099-03-02', to: '2099-03-01' }))).status,
    ).toBe(400)
    expect((await app.fetch(post('/v1/accounts/list', { createdFrom: '2024-02-29' }))).status).toBe(
      200,
    )
  })
})

describe('the record', () => {
  test('a read with no target or term keeps no empty fields', async () => {
    const { app, entries } = setup({ data })

    await app.fetch(post('/v1/accounts/list', {}))
    expect(Object.keys(entries[0]!)).not.toContain('target')
    expect(Object.keys(entries[0]!)).not.toContain('termHmac')
  })

  test('the term key, when set, is the one the HMAC uses', async () => {
    const termKey = randomBytes(32)
    const { app, entries } = setup({
      data,
      settings: {
        origin: 'https://panel.example.test',
        channelKeys: [Buffer.alloc(32, 9)],
        termKey,
      } as never,
    })

    await app.fetch(
      signedRequest('/v1/accounts/find', {
        method: 'POST',
        body: JSON.stringify({ email: 'a@example.com' }),
        session: OWNER_TOKEN,
        key: Buffer.alloc(32, 9),
      }),
    )
    expect(entries[0]?.termHmac).toBe(termHmacFor(termKey)('a@example.com'))
  })
})

describe('the body', () => {
  test('a body past the limit is refused while it streams, with no declared length', async () => {
    const { app } = setup({ data })
    const big = new TextEncoder().encode(JSON.stringify({ email: 'x'.repeat(40_000) }))
    const fields = {
      method: 'POST',
      target: '/v1/accounts/find',
      timestamp: String(NOW.getTime()),
      nonce: randomBytes(16).toString('base64url'),
      bodyHash: sha256Hex(big),
      session: OWNER_TOKEN,
      clientIp: '203.0.113.7',
    }
    const stream = new ReadableStream({
      start(controller) {
        for (let i = 0; i < big.length; i += 4096) controller.enqueue(big.slice(i, i + 4096))
        controller.close()
      },
    })
    const request = new Request('http://entry.internal/v1/accounts/find', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        [CHANNEL_HEADERS.timestamp]: fields.timestamp,
        [CHANNEL_HEADERS.nonce]: fields.nonce,
        [CHANNEL_HEADERS.bodyHash]: fields.bodyHash,
        [CHANNEL_HEADERS.session]: OWNER_TOKEN,
        [CHANNEL_HEADERS.clientIp]: fields.clientIp,
        [CHANNEL_HEADERS.signature]: signChannel(KEY, channelText(fields)),
      },
      body: stream,
      duplex: 'half',
    } as RequestInit)

    expect((await app.fetch(request)).status).toBe(400)
  })
})
