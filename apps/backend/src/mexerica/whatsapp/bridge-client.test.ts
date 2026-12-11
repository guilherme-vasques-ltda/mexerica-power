import { randomBytes } from 'node:crypto'

import { describe, expect, test } from 'bun:test'

import { bridgeAddress, BridgeClient, handshakeProof } from './bridge-client'
import { sessionSealKeys } from './session-crypto'
import { memorySealedRows, sealedSessionVault } from './session-vault'

import type { BridgeDial } from './bridge-client'

type Sent = { t: string; id?: number; m?: string; p?: any; ok?: boolean; r?: any; e?: any }

/** A scripted bridge on the other end of an in-memory pipe. */
function fakeBridge(answer: (frame: Sent) => unknown) {
  const sent: Sent[] = []
  let push: ((chunk: Uint8Array) => void) | undefined
  let closed: (() => void) | undefined
  const send = (frame: unknown) => push?.(new TextEncoder().encode(`${JSON.stringify(frame)}\n`))
  const dial: BridgeDial = async (handlers) => {
    push = (chunk) => {
      handlers.data(chunk)
    }
    closed = () => {
      handlers.close()
    }

    return {
      write(data) {
        for (const line of data.split('\n').filter(Boolean)) {
          const frame = JSON.parse(line) as Sent

          sent.push(frame)
          if (frame.t === 'req') queueMicrotask(() => send(answer(frame)))
        }
      },
      close: () => closed?.(),
    }
  }

  return { dial, sent, send, drop: () => closed?.() }
}

const ok = (frame: Sent, r: unknown = {}) => ({ t: 'res', id: frame.id, ok: true, r })
const TOKEN = 't'.repeat(40)
const SERVER_NONCE = 'b'.repeat(64)
const hello = (frame: Sent) =>
  frame.m === 'hello'
    ? ok(frame, {
        protocol: 2,
        bridge: '0.1.0',
        server: SERVER_NONCE,
        proof: handshakeProof(TOKEN, 'bridge', frame.p.client, SERVER_NONCE),
      })
    : ok(frame)
const tick = () => new Promise((resolve) => setTimeout(resolve, 5))

function client(dial: BridgeDial) {
  const rows = memorySealedRows()
  const keys = sessionSealKeys(randomBytes(32).toString('hex'))
  const vault = sealedSessionVault(rows, () => keys)

  return { rows, client: new BridgeClient({ dial, token: TOKEN, vault, timeoutMs: 200 }) }
}

describe('bridge client', () => {
  test('the features a bridge announces are kept; an older bridge announces none', async () => {
    const older = client(fakeBridge(hello).dial).client

    await older.connect()
    expect([...older.features]).toEqual([])
    const newer = client(
      fakeBridge((frame) =>
        frame.m === 'hello'
          ? ok(frame, { ...(hello(frame).r as object), features: ['media.upload', 7] })
          : ok(frame),
      ).dial,
    ).client

    await newer.connect()
    expect([...newer.features]).toEqual(['media.upload'])
  })

  test('both sides prove the token without sending it; another protocol version is refused', async () => {
    const good = fakeBridge(hello)

    await client(good.dial).client.connect()
    const client0 = good.sent[0]?.p.client as string

    expect(good.sent[0]).toMatchObject({ m: 'hello', p: { protocol: 2 } })
    expect(client0).toMatch(/^[0-9a-f]{64}$/)
    expect(good.sent[1]).toMatchObject({
      m: 'auth',
      p: { proof: handshakeProof(TOKEN, 'server', SERVER_NONCE, client0) },
    })
    expect(JSON.stringify(good.sent)).not.toContain(TOKEN)

    const bad = fakeBridge((frame) => ok(frame, { protocol: 1 }))

    await expect(client(bad.dial).client.connect()).rejects.toThrow('protocol')
    expect(bad.sent.map((frame) => frame.m)).toEqual(['hello'])
  })

  test('a bridge that cannot prove the token gets no proof and no session', async () => {
    const impostor = fakeBridge((frame) => {
      impostor.send({ t: 'req', id: 9, m: 'auth.read', p: { account: 'bot_1', keys: ['creds'] } })

      return ok(frame, {
        protocol: 2,
        bridge: '0.1.0',
        server: SERVER_NONCE,
        proof: 'f'.repeat(64),
      })
    })
    const { client: c, rows } = client(impostor.dial)
    const connecting = c.connect()

    await expect(connecting).rejects.toThrow('prove')
    expect(impostor.sent.map((frame) => frame.m ?? frame.e?.code)).toEqual([
      'hello',
      'unauthorized',
    ])
    expect(rows.rows.size).toBe(0)
  })

  test('a malformed bridge proof is refused, not thrown', async () => {
    for (const proof of ['é'.repeat(64), 'ab']) {
      const odd = fakeBridge((frame) =>
        ok(frame, { protocol: 2, bridge: '0.1.0', server: SERVER_NONCE, proof }),
      )

      await expect(client(odd.dial).client.connect()).rejects.toThrow('prove')
    }
  })

  test('answers session requests from the sealed vault', async () => {
    const bridge = fakeBridge(hello)
    const { client: c, rows } = client(bridge.dial)

    await c.connect()
    bridge.send({
      t: 'req',
      id: 1,
      m: 'auth.write',
      p: { account: 'bot_1', values: { creds: 'C' }, seq: 1 },
    })
    await tick()
    bridge.send({ t: 'req', id: 2, m: 'auth.read', p: { account: 'bot_1', keys: ['creds', 'x'] } })
    await tick()
    const replies = bridge.sent.filter((frame) => frame.t === 'res')

    expect(replies).toEqual([
      { t: 'res', id: 1, ok: true, r: {} },
      { t: 'res', id: 2, ok: true, r: { values: { creds: 'C', x: null } } },
    ])
    expect(JSON.stringify([...rows.rows.values()])).not.toContain('"C"')
  })

  test('refuses bad accounts, unknown methods and oversized values without detail', async () => {
    const bridge = fakeBridge(hello)
    const { client: c } = client(bridge.dial)

    await c.connect()
    bridge.send({ t: 'req', id: 1, m: 'auth.read', p: { account: '../x', keys: ['creds'] } })
    bridge.send({ t: 'req', id: 2, m: 'message.send', p: { account: 'bot_1' } })
    bridge.send({
      t: 'req',
      id: 3,
      m: 'auth.write',
      p: { account: 'bot_1', values: { creds: 'x'.repeat(300 * 1024) }, seq: 1 },
    })
    await tick()
    expect(bridge.sent.filter((frame) => frame.t === 'res').map((frame) => frame.e.code)).toEqual([
      'bad_request',
      'unknown_method',
      'bad_request',
    ])
  })

  test('delivers events and fails pending requests when the bridge goes away', async () => {
    const bridge = fakeBridge((frame) => (frame.m === 'stats' ? undefined : hello(frame)))
    const { client: c } = client(bridge.dial)
    const qrs: string[] = []
    let closed = 0

    c.onClose = () => closed++
    await c.connect()
    c.on('account.qr', (payload) => qrs.push(payload.qr))
    bridge.send({ t: 'evt', e: 'account.qr', p: { account: 'bot_1', qr: 'Q' } })
    const pending = c.request('stats')

    bridge.drop()
    await expect(pending).rejects.toThrow('closed')
    expect(qrs).toEqual(['Q'])
    expect(closed).toBe(1)
    await expect(c.request('stats')).rejects.toThrow('not connected')
  })

  test('addresses: only absolute unix paths, never tcp', () => {
    expect(bridgeAddress('unix:/run/a.sock')).toEqual({ unix: '/run/a.sock' })
    expect(() => bridgeAddress('tcp://whatsapp-bridge:7471')).toThrow()
    expect(() => bridgeAddress('unix:a.sock')).toThrow()
    expect(() => bridgeAddress('http://x:1')).toThrow()
  })
})

describe('host bridge client (MEP-397)', () => {
  test('without a vault the client connects with no hello and refuses session requests', async () => {
    const fake = fakeBridge((frame) =>
      frame.m === 'stats' ? ok(frame, { rss: 1, accounts: [] }) : ok(frame, { done: true }),
    )
    const client = new BridgeClient({ dial: fake.dial, token: '', timeoutMs: 200 })

    await expect(client.connect()).resolves.toEqual({ bridge: 'host' })
    expect(fake.sent.some((frame) => frame.m === 'hello')).toBe(false)
    expect(fake.sent.some((frame) => frame.m === 'auth')).toBe(false)
    await expect(client.request('stats')).resolves.toEqual({ rss: 1, accounts: [] })
    await expect(
      client.request('account.start', { account: 'bot1', generation: 1 }),
    ).resolves.toEqual({
      done: true,
    })

    // A session request from the host bridge is refused: the session is local there.
    fake.send({
      t: 'req',
      id: 99,
      m: 'auth.read',
      p: { account: 'bot1', generation: 1, keys: ['creds'] },
    })
    await tick()
    await tick()
    const refusal = fake.sent.find((frame) => frame.id === 99 && frame.t === 'res')

    expect(refusal).toBeDefined()
    expect(refusal?.ok).toBe(false)
    expect(refusal?.e?.code).toBe('session_is_local')
    client.close()
  })

  test('features come from the host bridge without a hello', async () => {
    const fake = fakeBridge((frame) => ok(frame, {}))
    const client = new BridgeClient({ dial: fake.dial, token: '', timeoutMs: 200 })

    await client.connect()
    expect(client.features.has('contact.picture')).toBe(true)
    client.close()
  })
})
