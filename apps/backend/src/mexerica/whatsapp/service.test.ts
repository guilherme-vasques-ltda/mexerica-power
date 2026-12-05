import { randomBytes } from 'node:crypto'

import { describe, expect, test } from 'bun:test'

import { memoryNumberStore } from './numbers'
import { WhatsappService } from './service'
import { sessionSealKeys } from './session-crypto'
import { memorySealedRows, sealedSessionVault } from './session-vault'

import type { BridgeDial } from './bridge-client'
import type { WhatsappNumber } from './numbers'
import type { PairingEvent } from './service'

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
          const r = frame.m === 'hello' ? { protocol: 1, bridge: '0.1.0' } : {}

          queueMicrotask(() => send({ t: 'res', id: frame.id, ok: true, r }))
        }
      },
      close: () => handlers.close(),
    }
  }
  const event = (e: string, p: unknown) => send({ t: 'evt', e, p })

  return { dial, sent, event, methods: () => sent.filter((f) => f.t === 'req').map((f) => f.m) }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 10))

async function setup(rows: Array<Partial<WhatsappNumber> & { botId: string }> = []) {
  const bridge = fakeBridge()
  const numbers = memoryNumberStore()
  const sealed = memorySealedRows()
  const keys = sessionSealKeys(randomBytes(32).toString('hex'))
  const vault = sealedSessionVault(sealed, () => keys)
  const alive = new Set<string>()
  let now = new Date('2026-12-05T12:00:00Z')

  for (const row of rows) {
    await numbers.ensure({ botId: row.botId, teamId: 'team', ownerId: 'owner' })
    await numbers.update(row.botId, row)
    alive.add(row.botId)
  }
  const service = new WhatsappService({
    dial: bridge.dial,
    token: 't'.repeat(40),
    vault,
    numbers,
    botAlive: async (number) => alive.has(number.botId),
    now: () => now,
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

  test('an opened number is stored masked, never in full', async () => {
    const { bridge, numbers, service } = await setup([
      { botId: 'bot_a', state: 'pairing', pairingUntil: new Date('2026-12-05T12:05:00Z') },
    ])
    const seen: PairingEvent[] = []

    service.subscribe('bot_a', (event) => seen.push(event))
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

    service.subscribe('bot_a', (event) => seen.push(event))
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

  test('the sweep removes the number of a deleted bot and closes expired pairings', async () => {
    const { numbers, alive, service, later } = await setup([
      { botId: 'bot_a', state: 'connected' },
      { botId: 'bot_b', state: 'pairing', pairingUntil: new Date('2026-12-05T12:05:00Z') },
    ])

    alive.delete('bot_a')
    later(10 * 60_000)
    await service.sweep()
    expect(await numbers.get('bot_a')).toBeNull()
    expect((await numbers.get('bot_b'))?.state).toBe('off')
    service.stop()
  })
})
