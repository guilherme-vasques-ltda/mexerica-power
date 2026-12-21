import { randomBytes } from 'node:crypto'

import { describe, expect, test } from 'bun:test'

import { handshakeProof } from './bridge-client'
import { memoryNumberStore } from './numbers'
import { WhatsappService } from './service'
import { sessionSealKeys } from './session-crypto'
import { memorySealedRows, sealedSessionVault, sessionAccount, sessionSeq } from './session-vault'

import type { BridgeDial } from './bridge-client'
import type { WhatsappNumber } from './numbers'
import { stopPending } from './service-types'

import type { PairingEvent, ServiceDeps } from './service-types'

type Sent = { t: string; id?: number; m?: string; p?: any }

function fakeBridge() {
  const sent: Sent[] = []
  let push: ((chunk: Uint8Array) => void) | undefined
  const send = (frame: unknown) => push?.(new TextEncoder().encode(`${JSON.stringify(frame)}\n`))
  const dial: BridgeDial = async (handlers) => {
    push = (chunk) => handlers.data(chunk)

    return {
      write(data) {
        for (const line of data.split('\n').filter(Boolean)) {
          const frame = JSON.parse(line) as Sent

          sent.push(frame)
          if (frame.t !== 'req') continue
          const server = 'b'.repeat(64)
          const r =
            frame.m === 'hello'
              ? {
                  protocol: 2,
                  bridge: '0.1.0',
                  server,
                  proof: handshakeProof('t'.repeat(40), 'bridge', frame.p.client, server),
                }
              : {}

          queueMicrotask(() => send({ t: 'res', id: frame.id, ok: true, r }))
        }
      },
      close: () => handlers.close(),
    }
  }
  const event = (e: string, p: unknown) => send({ t: 'evt', e, p })

  let nextId = 1000
  const ask = (m: string, p: unknown) => {
    const id = nextId++

    send({ t: 'req', id, m, p })

    return () => sent.find((f) => f.t === 'res' && f.id === id) as any
  }

  return {
    dial,
    sent,
    event,
    ask,
    methods: () => sent.filter((f) => f.t === 'req').map((f) => f.m),
  }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 10))

async function setup(
  rows: (Partial<WhatsappNumber> & { botId: string })[] = [],
  options: { liveFailsOnce?: boolean; dead?: string[]; deps?: Partial<ServiceDeps> } = {},
) {
  const bridge = fakeBridge()
  const numbers = memoryNumberStore()
  const live = numbers.live.bind(numbers)

  if (options.liveFailsOnce) {
    numbers.live = async () => {
      numbers.live = live

      throw new Error('database not ready')
    }
  }
  const sealed = memorySealedRows()
  const keys = sessionSealKeys(randomBytes(32).toString('hex'))
  const vault = sealedSessionVault(sealed, () => keys)
  const alive = new Set<string>()
  let now = new Date('2026-12-05T12:00:00Z')

  for (const row of rows) {
    await numbers.ensure({ botId: row.botId, teamId: 'team', ownerId: 'owner' })
    await numbers.update(row.botId, row)
    if (!options.dead?.includes(row.botId)) alive.add(row.botId)
  }
  const service = new WhatsappService({
    dial: bridge.dial,
    token: 't'.repeat(40),
    vault,
    numbers,
    botAlive: async (number) => alive.has(number.botId),
    now: () => now,
    ...options.deps,
  })

  service.start()
  await tick()

  return {
    bridge,
    numbers,
    vault,
    alive,
    service,
    later: (ms: number) => {
      now = new Date(now.getTime() + ms)
    },
  }
}

describe('WhatsApp service', () => {
  test('after linking, the bridge gets back every linked number; an expired pairing is closed', async () => {
    const { bridge, numbers, service } = await setup([
      { botId: 'bot_a', state: 'connected' },
      { botId: 'bot_b', state: 'pairing', pairingUntil: new Date('2026-12-05T11:00:00Z') },
      { botId: 'bot_c', state: 'off' },
    ])

    expect(service.connected()).toBe(true)
    const starts = bridge.sent.filter((f) => f.m === 'account.start').map((f) => f.p.account)

    expect(starts).toEqual(['bot_a'])
    expect((await numbers.get('bot_b'))?.state).toBe('off')
    service.stop()
  })

  test('a resume re-checks the bot and its owner: a gone one is unlinked and removed, not restarted', async () => {
    const { bridge, numbers, vault, service } = await setup(
      [
        { botId: 'bot_a', state: 'connected' },
        { botId: 'bot_b', state: 'connected' },
      ],
      { dead: ['bot_b'] },
    )

    await tick()
    const starts = bridge.sent.filter((f) => f.m === 'account.start').map((f) => f.p.account)

    expect(starts).toEqual(['bot_a'])
    expect(bridge.sent.find((f) => f.m === 'account.logout')?.p.account).toBe('bot_b')
    expect(await numbers.get('bot_b')).toBeNull()
    expect(await vault.read('bot_b', ['creds'])).toEqual({ creds: null })
    service.stop()
  })

  test('a session turned off by another server copy stays gone: its reads and writes are refused', async () => {
    const { bridge, numbers, vault, service } = await setup([
      { botId: 'bot_a', state: 'connected' },
    ])

    await vault.write('bot_a', { creds: 'C' }, 1)
    await service.forget((await numbers.get('bot_a'))!)
    const write = bridge.ask('auth.write', {
      account: 'bot_a',
      generation: 0,
      values: { creds: 'NEW' },
      seq: 99,
    })
    const read = bridge.ask('auth.read', { account: 'bot_a', generation: 0, keys: ['creds'] })

    await tick()
    await vault.write('bot_a', { creds: 'LATE' }, sessionSeq())
    expect(write()).toMatchObject({ ok: false, e: { code: 'retired' } })
    expect(read()).toMatchObject({ ok: false, e: { code: 'retired' } })
    expect(await vault.read('bot_a', ['creds'])).toEqual({ creds: null })
    service.stop()
  })

  test('turned off while the bridge was away: its socket is stopped on the next link', async () => {
    const { bridge, numbers, service } = await setup([{ botId: 'bot_a', state: 'connected' }])

    service.stop()
    await service.forget((await numbers.get('bot_a'))!)
    expect((await numbers.get('bot_a'))?.pendingStop).toBe(0)
    service.start()
    await tick()
    expect(bridge.sent.filter((f) => f.m === 'account.stop').map((f) => f.p)).toEqual([
      { account: 'bot_a', generation: 0 },
    ])
    expect((await numbers.get('bot_a'))?.pendingStop).toBeNull()
    service.stop()
  })

  test('a pending stop is cleared only by its own confirmation, and the sweep takes it over', async () => {
    const { bridge, numbers, service } = await setup([{ botId: 'bot_a', state: 'off' }])

    await numbers.update('bot_a', { pendingStop: 0 })
    const slow = {
      request: async () => {
        await numbers.update('bot_a', { pendingStop: 1 })
      },
    }

    expect(await stopPending(numbers, slow)).toBe(true)
    expect((await numbers.get('bot_a'))?.pendingStop).toBe(1)
    await service.sweep()
    expect(bridge.sent.filter((f) => f.m === 'account.stop').map((f) => f.p)).toContainEqual({
      account: 'bot_a',
      generation: 1,
    })
    expect((await numbers.get('bot_a'))?.pendingStop).toBeNull()
    service.stop()
  })

  test('an opened number is stored masked, never in full', async () => {
    const { bridge, numbers, service } = await setup([
      { botId: 'bot_a', state: 'pairing', pairingUntil: new Date('2026-12-05T12:05:00Z') },
    ])
    const seen: PairingEvent[] = []

    service.subscribe('bot_a', 0, (event) => seen.push(event))
    bridge.event('account.qr', { account: 'bot_a', qr: 'QR-DATA' })
    await tick()
    bridge.event('account.state', {
      account: 'bot_a',
      state: 'open',
      me: '5511987654350:12@s.whatsapp.net',
    })
    await tick()
    const number = await numbers.get('bot_a')

    expect(number).toMatchObject({ state: 'connected', maskedNumber: '+55 •• ••••-••50' })
    expect(JSON.stringify(number)).not.toContain('987654')
    expect(seen.map((event) => event.type)).toEqual(['qr', 'state'])
    service.stop()
  })

  test('a QR for a number that is not pairing goes nowhere', async () => {
    const { bridge, service } = await setup([{ botId: 'bot_a', state: 'connected' }])
    const seen: PairingEvent[] = []

    service.subscribe('bot_a', 0, (event) => seen.push(event))
    bridge.event('account.qr', { account: 'bot_a', qr: 'QR-DATA' })
    await tick()
    expect(seen).toEqual([])
    service.stop()
  })

  test('unlinked by the phone: the session is deleted and the number asks to reconnect', async () => {
    const { bridge, numbers, vault, service } = await setup([
      { botId: 'bot_a', state: 'connected' },
    ])

    await vault.write('bot_a', { creds: 'C' }, 1)
    bridge.event('account.state', { account: 'bot_a', state: 'logged-out', reason: 401 })
    await tick()
    expect((await numbers.get('bot_a'))?.state).toBe('needs-reconnect')
    expect(await vault.read('bot_a', ['creds'])).toEqual({ creds: null })
    service.stop()
  })

  test('disconnect unlinks, deletes the session and turns the number off', async () => {
    const { bridge, numbers, vault, service } = await setup([
      { botId: 'bot_a', state: 'connected' },
    ])

    await vault.write('bot_a', { creds: 'C' }, 1)
    expect(await service.disconnect((await numbers.get('bot_a'))!, false)).toEqual({
      unlinked: true,
    })
    expect(bridge.methods()).toContain('account.logout')
    expect(await vault.read('bot_a', ['creds'])).toEqual({ creds: null })
    expect((await numbers.get('bot_a'))?.state).toBe('off')
    service.stop()
  })

  test('the sweep removes the number of a deleted bot, which comes back on a fresh generation, and closes expired pairings', async () => {
    const { numbers, alive, service, later } = await setup([
      { botId: 'bot_a', state: 'connected' },
      { botId: 'bot_b', state: 'pairing', pairingUntil: new Date('2026-12-05T12:05:00Z') },
    ])

    alive.delete('bot_a')
    later(10 * 60_000)
    await service.sweep()
    expect(await numbers.get('bot_a')).toBeNull()
    expect((await numbers.get('bot_b'))?.state).toBe('off')
    alive.add('bot_a')
    const restored = await numbers.ensure({ botId: 'bot_a', teamId: 'team', ownerId: 'owner' })

    expect(restored).toMatchObject({ state: 'off', risk: null, generation: 1 })
    expect((await service.startPairing(restored)).generation).toBe(2)
    service.stop()
  })

  test('the sweep keeps the number of a deleted bot until its stop pending at the bridge is confirmed', async () => {
    const { numbers, alive, service } = await setup([{ botId: 'bot_a', state: 'off' }])

    await numbers.update('bot_a', { pendingStop: 0, generation: 1 })
    alive.delete('bot_a')
    service.stop()
    await service.sweep()
    expect((await numbers.get('bot_a'))?.pendingStop).toBe(0)
  })

  test('removing the number of a deleted bot retires every older attempt left by a cut pairing', async () => {
    const { numbers, vault, alive, service } = await setup([{ botId: 'bot_a', state: 'off' }])

    await numbers.update('bot_a', { generation: 2 })
    for (const generation of [0, 1, 2]) {
      await vault.write(sessionAccount('bot_a', generation), { creds: 'C' }, 1)
    }
    alive.delete('bot_a')
    await service.sweep()
    expect(await numbers.get('bot_a')).toBeNull()
    for (const generation of [0, 1, 2]) {
      expect(await vault.read(sessionAccount('bot_a', generation), ['creds'])).toEqual({
        creds: null,
      })
    }
    service.stop()
  })

  test('a bot id the bridge refuses never clears a key, and a real bot clears all of its own', async () => {
    const { numbers, vault, alive, service } = await setup([
      { botId: 'bot_a', state: 'off', generation: 1 },
      { botId: 'bot_a#1', state: 'connected' },
      { botId: 'bot_b', state: 'connected', generation: 2 },
      { botId: 'bot_b#2', state: 'off' },
    ])

    await vault.write('bot_a#1', { creds: 'A' }, 1)
    await vault.write('bot_b#2', { creds: 'B' }, 1)
    alive.delete('bot_a')
    alive.delete('bot_b#2')
    await service.sweep()
    expect(await numbers.get('bot_a')).toBeNull()
    expect(await numbers.get('bot_b#2')).toBeNull()
    // Only bot_a could have written its attempt 1; the record named like it never had a session.
    expect(await vault.read('bot_a#1', ['creds'])).toEqual({ creds: null })
    expect(await vault.read('bot_b#2', ['creds'])).toEqual({ creds: 'B' })
    service.stop()
  })

  test('a record whose bot id the bridge refused retires without it, leaving the real bot alone', async () => {
    const { bridge, numbers, vault, alive, service } = await setup([
      { botId: 'bot_c', state: 'connected', generation: 1 },
      {
        botId: 'bot_c#1',
        state: 'pairing',
        pairingUntil: new Date('2026-12-05T12:05:00Z'),
        pendingStop: 0,
      },
    ])

    await vault.write('bot_c#1', { creds: 'C' }, 1)
    alive.delete('bot_c#1')
    await service.sweep()
    expect(await numbers.get('bot_c#1')).toBeNull()
    expect(
      bridge.sent.filter((f) => f.p?.account === 'bot_c#1' && f.m === 'account.logout'),
    ).toEqual([])
    expect(await vault.read('bot_c#1', ['creds'])).toEqual({ creds: 'C' })
    expect((await numbers.get('bot_c'))?.state).toBe('connected')
    service.stop()
  })

  test('replaced by another connection (440): the session stays and the number waits to reconnect', async () => {
    const { bridge, numbers, vault, service } = await setup([
      { botId: 'bot_a', state: 'connected' },
    ])

    await vault.write('bot_a', { creds: 'C' }, 1)
    bridge.event('account.state', { account: 'bot_a', state: 'closed', reason: 440 })
    await tick()
    expect((await numbers.get('bot_a'))?.state).toBe('reconnecting')
    expect(await vault.read('bot_a', ['creds'])).toEqual({ creds: 'C' })
    await service.sweep()
    expect(bridge.sent.filter((f) => f.m === 'account.start')).toHaveLength(2)
    service.stop()
  })

  test('without the bridge, disconnect fails and changes nothing', async () => {
    const { numbers, vault, service } = await setup([{ botId: 'bot_a', state: 'connected' }])

    await vault.write('bot_a', { creds: 'C' }, 1)
    service.stop()
    await expect(service.disconnect((await numbers.get('bot_a'))!, false)).rejects.toThrow()
    expect((await numbers.get('bot_a'))?.state).toBe('connected')
    expect(await vault.read('bot_a', ['creds'])).toEqual({ creds: 'C' })
  })

  test('a late open never brings back a number that was turned off', async () => {
    const { bridge, numbers, service } = await setup([{ botId: 'bot_a', state: 'connected' }])

    await service.disconnect((await numbers.get('bot_a'))!, false)
    bridge.event('account.state', { account: 'bot_a', state: 'open' })
    bridge.event('account.state', { account: 'bot_a', state: 'logged-out', reason: 401 })
    await tick()
    expect((await numbers.get('bot_a'))?.state).toBe('off')
    service.stop()
  })

  test('a logout notice for a number being paired again keeps the new session', async () => {
    const { bridge, numbers, vault, service } = await setup([
      { botId: 'bot_a', state: 'pairing', pairingUntil: new Date('2026-12-05T12:05:00Z') },
    ])

    await vault.write('bot_a', { creds: 'new' }, 1)
    bridge.event('account.state', { account: 'bot_a', state: 'logged-out', reason: 401 })
    await tick()
    expect((await numbers.get('bot_a'))?.state).toBe('pairing')
    expect(await vault.read('bot_a', ['creds'])).toEqual({ creds: 'new' })
    service.stop()
  })

  test('an open that arrives after the pairing window closes the pairing instead', async () => {
    const { bridge, numbers, later, service } = await setup([
      { botId: 'bot_a', state: 'pairing', pairingUntil: new Date('2026-12-05T12:05:00Z') },
    ])

    later(5 * 60_000 + 1000)
    bridge.event('account.state', { account: 'bot_a', state: 'open' })
    await tick()
    expect((await numbers.get('bot_a'))?.state).toBe('off')
    expect(bridge.sent.find((f) => f.m === 'account.logout')?.p).toEqual({
      account: 'bot_a',
      generation: 0,
    })
    service.stop()
  })

  test('numbers come back even when the database answers after the bridge', async () => {
    const { bridge, numbers, service } = await setup([{ botId: 'bot_a', state: 'connected' }], {
      liveFailsOnce: true,
    })

    expect(bridge.sent.filter((f) => f.m === 'account.start')).toHaveLength(0)
    await new Promise((resolve) => setTimeout(resolve, 1100))
    expect(bridge.sent.filter((f) => f.m === 'account.start')).toHaveLength(1)
    expect((await numbers.get('bot_a'))?.state).toBe('connected')
    service.stop()
  })

  test('a failed resume says why in the log', async () => {
    const logged: unknown[] = []
    const { service } = await setup([{ botId: 'bot_a', state: 'connected' }], {
      liveFailsOnce: true,
      deps: { log: (name, fields) => logged.push([name, fields]) },
    })

    expect(logged).toContainEqual(['whatsapp.resume_failed', { reason: 'Error', attempt: 0 }])
    service.stop()
  })

  test('a linked number with no saved choices takes messages and history after a relink', async () => {
    const stored: [string, boolean][] = []
    const { bridge, service } = await setup(
      [{ botId: 'bot_a', state: 'connected', generation: 1, settings: {} }],
      {
        deps: {
          inbox: {
            receive: async (_bot, message, _now, options) => {
              stored.push([message.id, options?.history === true])

              return true
            },
            wipe: async () => {},
            expire: async () => {},
            cleanRetired: async () => {},
          },
        },
      },
    )
    const message = (id: string) => ({
      account: 'bot_a',
      generation: 1,
      id,
      chat: '5511987654321@s.whatsapp.net',
      sender: '5511987654321@s.whatsapp.net',
      fromMe: false,
      group: false,
      kind: 'text',
      text: 'oi',
      timestamp: Math.floor(new Date('2026-12-05T11:59:00Z').getTime() / 1000),
    })

    expect(bridge.sent.find((f) => f.m === 'account.start')?.p).toEqual({
      account: 'bot_a',
      generation: 1,
    })
    bridge.event('message.received', message('M1'))
    bridge.event('message.history', message('H1'))
    await tick()
    expect(stored).toEqual([
      ['M1', false],
      ['H1', true],
    ])
    service.stop()
  })

  test('a late logout notice of an earlier session never touches the next one', async () => {
    const { bridge, numbers, vault, service } = await setup([
      { botId: 'bot_a', state: 'needs-reconnect', generation: 2 },
    ])

    await service.startPairing((await numbers.get('bot_a'))!)
    expect(bridge.sent.find((f) => f.m === 'account.start')?.p).toEqual({
      account: 'bot_a',
      generation: 3,
    })
    bridge.event('account.state', { account: 'bot_a', generation: 3, state: 'open' })
    await tick()
    await vault.write(sessionAccount('bot_a', 3), { creds: 'new' }, sessionSeq())
    bridge.event('account.state', { account: 'bot_a', generation: 2, state: 'logged-out' })
    bridge.event('account.state', { account: 'bot_a', state: 'open' })
    await tick()
    expect(await numbers.get('bot_a')).toMatchObject({ state: 'connected', generation: 3 })
    expect(await vault.read(sessionAccount('bot_a', 3), ['creds'])).toEqual({ creds: 'new' })
    service.stop()
  })

  test('a disconnect fences the bridge against starts from an older read', async () => {
    const { bridge, numbers, service } = await setup([
      { botId: 'bot_a', state: 'connected', generation: 4 },
    ])

    await service.disconnect((await numbers.get('bot_a'))!, false)
    expect(bridge.sent.find((f) => f.m === 'account.logout')?.p).toEqual({
      account: 'bot_a',
      generation: 4,
    })
    expect(await numbers.get('bot_a')).toMatchObject({ state: 'off', generation: 5 })
    service.stop()
  })

  test('a pairing stream hears only its own attempt', async () => {
    const { bridge, numbers, service } = await setup([
      {
        botId: 'bot_a',
        state: 'pairing',
        generation: 1,
        pairingUntil: new Date('2026-12-05T12:05:00Z'),
      },
    ])
    const seen: PairingEvent[] = []

    service.subscribe('bot_a', 1, (event) => seen.push(event))
    await numbers.update('bot_a', { generation: 2 })
    bridge.event('account.qr', { account: 'bot_a', generation: 2, qr: 'NEXT-ATTEMPT' })
    await tick()
    expect(seen).toEqual([])
    service.stop()
  })

  test('a revocation that finishes late deletes only its own attempt', async () => {
    const { numbers, vault, service } = await setup([
      { botId: 'bot_a', state: 'connected', generation: 2 },
    ])

    await vault.write(sessionAccount('bot_a', 2), { creds: 'revoked' }, sessionSeq())
    const revoked = (await numbers.get('bot_a'))!

    await numbers.update('bot_a', { state: 'needs-reconnect' })
    await service.startPairing((await numbers.get('bot_a'))!)
    await vault.write(sessionAccount('bot_a', 3), { creds: 'new' }, sessionSeq())
    await vault.clear(sessionAccount(revoked.botId, revoked.generation))
    expect(await vault.read(sessionAccount('bot_a', 3), ['creds'])).toEqual({ creds: 'new' })
    expect(await vault.read(sessionAccount('bot_a', 2), ['creds'])).toEqual({ creds: null })
    service.stop()
  })

  test('a suspended number is not reopened after a link nor by the sweep, and nothing of it is erased; others are', async () => {
    const { bridge, numbers, service, later } = await setup(
      [
        { botId: 'bot_a', state: 'connected', generation: 2 },
        { botId: 'bot_b', state: 'connected', generation: 1 },
      ],
      { deps: { suspended: async (n) => n.botId === 'bot_a' } },
    )
    const starts = () => bridge.sent.filter((f) => f.m === 'account.start').map((f) => f.p.account)

    expect(starts()).toEqual(['bot_b'])
    later(10 * 60_000)
    await service.sweep()
    expect(starts()).toEqual(['bot_b', 'bot_b'])
    expect(bridge.methods()).not.toContain('account.logout')
    expect(await numbers.get('bot_a')).toMatchObject({ state: 'connected', generation: 2 })
    service.stop()
  })
})
