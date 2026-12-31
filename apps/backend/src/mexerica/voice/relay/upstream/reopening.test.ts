import { describe, expect, test } from 'bun:test'

import { AppError } from '@/lib/errors'

import { providerFailed, providerSocketError } from '../../provider-socket'

import { startReopening } from './reopening'

import type { SaidBefore } from '../call-history'
import type { Upstream, UpstreamEvent, UpstreamListener } from './types'

type Opened = {
  emit: UpstreamListener
  before?: SaidBefore[]
  signal: AbortSignal
  closes: number
  audio: number
}

/** Provider sessions the test drives by hand; `refuse` makes the next openings fail. */
async function harness(options: { waitsMs?: number[]; check?: () => Promise<unknown> } = {}) {
  const sessions: Opened[] = []
  const events: UpstreamEvent[] = []
  const state = { now: 0, refuse: [] as Error[], hold: undefined as Promise<void> | undefined }
  const upstream = await startReopening({
    open: async (emit, signal, before) => {
      const session: Opened = { emit, before, signal, closes: 0, audio: 0 }

      sessions.push(session)
      const refused = state.refuse.shift()

      if (refused) throw refused
      await state.hold

      return {
        sendAudio: () => {
          session.audio++

          return true
        },
        endAudio: () => undefined,
        close: () => {
          session.closes++
          emit({ type: 'closed', reason: 'client' })
        },
        tell: () => `note-${sessions.length}`,
      } satisfies Upstream
    },
    check: options.check ?? (() => Promise.resolve()),
    onEvent: (event) => events.push(event),
    signal: new AbortController().signal,
    waitsMs: options.waitsMs ?? [0, 0, 0, 0],
    now: () => state.now,
  })

  return {
    upstream,
    sessions,
    events,
    state,
    types: () => events.map(({ type }) => type),
    drop: (at = sessions.length - 1) => sessions[at]?.emit({ type: 'closed', reason: 'dropped' }),
    /** The socket closed with no `session.closed`, as the adapter tells it. */
    vanish: () => {
      const emit = sessions.at(-1)?.emit

      emit?.({ type: 'error', error: providerFailed() })
      emit?.({ type: 'closed', reason: 'provider' })
    },
  }
}

const settle = () => Bun.sleep(15)

describe('a provider session that is lost', () => {
  test.each(['drop', 'vanish'] as const)('%s: another opens and the call goes on', async (how) => {
    const h = await harness()

    h[how]()
    expect(h.types()).toEqual(['reopening'])
    expect(h.upstream.sendAudio(new Uint8Array(2))).toBe(false)
    expect(h.upstream.tell?.('x' as never, 'commentary', null)).toBeUndefined()
    await settle()
    expect(h.types()).toEqual(['reopening', 'resumed'])
    expect(h.upstream.sendAudio(new Uint8Array(2))).toBe(true)
    expect(h.sessions.map(({ audio }) => audio)).toEqual([0, 1])
  })

  test('the new session starts from what was said in this call, in order and without secrets', async () => {
    const h = await harness()
    const secret = `ghp_${'a1B2c3D4e5F6g7H8i9'.repeat(2)}`

    expect(h.sessions[0]?.before).toBeUndefined()
    for (const text of ['meu pedido ', 'é o 123'])
      h.sessions[0]?.emit({ type: 'transcript', speaker: 'person', text })
    h.sessions[0]?.emit({ type: 'transcript', speaker: 'operator', text: 'certo, 123' })
    h.sessions[0]?.emit({ type: 'transcript', speaker: 'person', text: `a chave é ${secret}` })
    h.drop()
    await settle()
    const before = h.sessions[1]?.before ?? []

    expect(before.slice(0, 2) as unknown[]).toEqual([
      { speaker: 'person', text: 'meu pedido é o 123' },
      { speaker: 'operator', text: 'certo, 123' },
    ])
    expect(before).toHaveLength(3)
    expect(JSON.stringify(before)).not.toContain(secret)
  })

  test('a long call hands over only its latest words, within what the provider takes', async () => {
    const h = await harness()

    for (let i = 0; i < 300; i++)
      h.sessions[0]?.emit({
        type: 'transcript',
        speaker: i % 2 ? 'operator' : 'person',
        text: `frase ${i} ${'palavra '.repeat(40)}`,
      })
    h.drop()
    await settle()
    const before = h.sessions[1]?.before ?? []

    expect(before.length).toBeLessThanOrEqual(60)
    expect(before.reduce((sum, { text }) => sum + text.length, 0)).toBeLessThanOrEqual(8_000)
    expect(before.at(-1)?.text).toStartWith('frase 299')
  })

  test('nothing a lost session still says reaches the call', async () => {
    const h = await harness()

    h.drop()
    h.sessions[0]?.emit({ type: 'audio', pcm: new Uint8Array(2) })
    h.sessions[0]?.emit({ type: 'closed', reason: 'provider' })
    await settle()
    h.sessions[0]?.emit({ type: 'delegation', id: 'old', client: true })
    expect(h.types()).toEqual(['reopening', 'resumed'])
  })

  test('billed seconds add up over the sessions', async () => {
    const h = await harness()

    h.sessions[0]?.emit({ type: 'usage', seconds: 40 })
    h.drop()
    await settle()
    h.sessions[1]?.emit({ type: 'usage', seconds: 5 })
    expect(h.events.at(-1)).toEqual({ type: 'usage', seconds: 45 })
  })

  test('openings in a row are limited, then the call is told it was lost', async () => {
    const h = await harness()

    h.state.refuse = Array.from({ length: 9 }, providerFailed)
    h.drop()
    // Four openings in a row can outlast one settle on a busy machine.
    while (!h.types().includes('closed')) await settle()
    await settle()
    expect(h.sessions).toHaveLength(5)
    expect(h.events).toEqual([{ type: 'reopening' }, { type: 'closed', reason: 'lost' }])
  })

  test('sessions that keep dropping count together; one that held starts the count again', async () => {
    const h = await harness()

    for (let i = 0; i < 3; i++) {
      h.drop()
      await settle()
    }
    h.state.now += 60_000
    for (let i = 0; i < 4; i++) {
      h.drop()
      await settle()
    }
    expect(h.types()).not.toContain('closed')
    h.drop()
    await settle()
    expect(h.events.at(-1)).toEqual({ type: 'closed', reason: 'lost' })
    expect(h.sessions).toHaveLength(8)
  })
})

describe('what never reopens', () => {
  test.each([
    ['a usage limit', { error: { code: 'rate_limit_exceeded' } }],
    ['a refused key', { error: { code: 'invalid_api_key' } }],
  ])('%s ends the call', async (_what, event) => {
    const h = await harness()

    h.sessions[0]?.emit({ type: 'error', error: providerSocketError(event) })
    h.sessions[0]?.emit({ type: 'closed', reason: 'provider' })
    await settle()
    expect(h.types()).toEqual(['error', 'closed'])
    expect(h.sessions).toHaveLength(1)
  })

  test('a session the provider ended itself, by its safety filter or its time, ends the call', async () => {
    const h = await harness()

    h.sessions[0]?.emit({ type: 'closed', reason: 'provider' })
    await settle()
    expect(h.events).toEqual([{ type: 'closed', reason: 'provider' }])
    expect(h.sessions).toHaveLength(1)
  })

  test('a key refused while it reopens ends the call with that, without using up the openings', async () => {
    const refused = new AppError(422, 'voice_key_invalid', 'refused')
    const h = await harness({ waitsMs: [0, 500], check: () => Promise.reject(refused) })

    h.state.refuse = [providerSocketError({ error: { code: 'invalid_api_key' } })]
    h.drop()
    await settle()
    expect(h.events).toEqual([
      { type: 'reopening' },
      { type: 'error', error: refused },
      { type: 'closed', reason: 'provider' },
    ])
    await Bun.sleep(550)
    expect(h.sessions).toHaveLength(2)
  })

  test('hanging up while it reopens cancels the opening, and one that opens anyway is closed', async () => {
    const h = await harness()
    let release = () => {}

    h.state.hold = new Promise((resolve) => {
      release = resolve
    })
    h.drop()
    await settle()
    h.upstream.close()
    expect(h.sessions[1]?.signal.aborted).toBe(true)
    expect(h.events.at(-1)).toEqual({ type: 'closed', reason: 'client' })
    release()
    await settle()
    expect(h.sessions[1]?.closes).toBe(1)
    expect(h.types()).toEqual(['reopening', 'closed'])
  })
})
