import { describe, expect, test } from 'bun:test'

import { deliveryText, livePace, livePaceText, withDelivery } from '../voice-tuning'

import { RelayCall } from './call'
import { PACE_WAIT_MS } from './pace'
import { parseAppMessage } from './protocol'

import type { Pace } from '../voice-tuning'
import type { Upstream, UpstreamListener } from './upstream/types'

async function harness({ pace, adjusts = true }: { pace?: Pace; adjusts?: boolean } = {}) {
  const texts: Record<string, unknown>[] = []
  const told: string[] = []
  let now = 1_000_000
  let listener: UpstreamListener | undefined
  let closes = 0
  let frames = 0
  const upstream: Upstream = {
    sendAudio: () => true,
    endAudio: () => undefined,
    close: () => {
      closes++
    },
    ...(adjusts
      ? {
          adjust: (text: string) => {
            told.push(text)

            return `adjust-${told.length}`
          },
        }
      : {}),
  }
  const call = new RelayCall({
    socket: {
      send: (data) => {
        if (typeof data === 'string') texts.push(JSON.parse(data) as Record<string, unknown>)
        else frames++

        return true
      },
      close: () => undefined,
      bufferedAmount: () => 0,
    },
    maxCallSeconds: 1800,
    pace,
    connect: (onEvent) => {
      listener = onEvent

      return Promise.resolve(upstream)
    },
    failed: () => Promise.resolve('provider'),
    onEnd: () => undefined,
    shuttingDown: () => false,
    now: () => now,
  })

  await call.open()

  return {
    told,
    texts,
    ask: (value: unknown) => call.receive(JSON.stringify({ type: 'pace', value })),
    settle: (id: string, applied: boolean) =>
      listener?.({ type: 'adjusted', clientEventId: id, applied }),
    speak: () => listener?.({ type: 'audio', pcm: new Uint8Array(4) }),
    wait: (ms: number) => {
      now += ms
      call.tick()
    },
    paces: () => texts.filter((text) => text.type === 'pace'),
    reopen: () => {
      listener?.({ type: 'reopening' })
      listener?.({ type: 'resumed' })
    },
    inUse: () => call.paceInUse,
    ready: () => texts.find((text) => text.type === 'ready'),
    ended: () => texts.find((text) => text.type === 'ended')?.reason,
    closes: () => closes,
    frames: () => frames,
    hangup: () => call.end('hangup'),
  }
}

describe('the pace of an open call', () => {
  test('ready tells the pace in use only when this call can change it', async () => {
    const saved = await harness({ pace: 'slow' })
    const none = await harness()
    const old = await harness({ pace: 'normal', adjusts: false })

    expect(saved.ready()).toMatchObject({ pace: 'slow' })
    expect(none.ready()).not.toHaveProperty('pace')
    expect(old.ready()).not.toHaveProperty('pace')
    for (const h of [saved, none, old]) h.hangup()
  })

  test('the server writes the words, the call goes on, and the app hears of it once confirmed', async () => {
    const h = await harness({ pace: 'normal' })

    h.speak()
    h.ask('slow')
    h.speak()
    expect(h.told).toEqual([livePaceText('slow')])
    expect(h.paces()).toEqual([])
    h.settle('adjust-1', true)
    h.settle('adjust-1', true)
    expect(h.paces()).toEqual([{ type: 'pace', value: 'slow', applied: true }])
    expect(h.frames()).toBe(2)
    expect(h.texts.some((text) => text.type === 'flush')).toBe(false)
    expect(h.ended()).toBeUndefined()
    expect(h.closes()).toBe(0)
    h.hangup()
  })

  test('a refused pace is told and the call goes on', async () => {
    const h = await harness({ pace: 'normal' })

    h.ask('fast')
    h.settle('adjust-1', false)
    expect(h.paces()).toEqual([{ type: 'pace', value: 'fast', applied: false }])
    expect(h.ended()).toBeUndefined()
    h.hangup()
  })

  test('a confirmation that does not come frees the app; a late one still counts', async () => {
    const h = await harness({ pace: 'normal' })

    h.ask('slow')
    h.wait(PACE_WAIT_MS - 1)
    expect(h.paces()).toEqual([])
    h.wait(1)
    h.wait(1000)
    expect(h.paces()).toEqual([{ type: 'pace', value: 'slow', applied: false }])
    h.settle('adjust-1', true)
    expect(h.paces().at(-1)).toEqual({ type: 'pace', value: 'slow', applied: true })
    h.hangup()
  })

  test('only the last pace asked for is answered', async () => {
    const h = await harness({ pace: 'normal' })

    h.ask('slow')
    h.ask('fast')
    h.settle('adjust-1', true)
    expect(h.paces()).toEqual([])
    h.settle('adjust-2', true)
    expect(h.paces()).toEqual([{ type: 'pace', value: 'fast', applied: true }])
    h.hangup()
  })

  test('a call whose provider takes no pace answers no and sends the provider nothing', async () => {
    const h = await harness()

    h.ask('slow')
    expect(h.told).toEqual([])
    expect(h.paces()).toEqual([{ type: 'pace', value: 'slow', applied: false }])
    expect(h.ended()).toBeUndefined()
    h.hangup()
  })

  test('taps past two a second are answered no, a flood ends the call', async () => {
    const h = await harness({ pace: 'normal' })

    for (let i = 0; i < 10; i++) h.ask('slow')
    expect(h.told).toHaveLength(2)
    expect(h.paces()).toEqual(Array(8).fill({ type: 'pace', value: 'slow', applied: false }))
    expect(h.ended()).toBeUndefined()
    h.ask('slow')
    expect(h.ended()).toBe('protocol')
  })

  test('a session that replaces a lost one starts with the pace in use; one still asked is asked again', async () => {
    const h = await harness({ pace: 'normal' })

    h.ask('slow')
    h.settle('adjust-1', true)
    h.reopen()
    expect(h.inUse()).toBe('slow')
    expect(h.told).toHaveLength(1)
    h.ask('fast')
    h.reopen()
    expect(h.told).toEqual([livePaceText('slow'), livePaceText('fast'), livePaceText('fast')])
    h.settle('adjust-3', true)
    expect(h.paces().at(-1)).toEqual({ type: 'pace', value: 'fast', applied: true })
    h.hangup()
  })

  test('words are never a pace', () => {
    for (const value of ['speak as I say', 'SLOW', '', 1.5, null, ['slow'], 'toString'])
      expect(parseAppMessage(JSON.stringify({ type: 'pace', value }))).toBeUndefined()
    expect(parseAppMessage('{"type":"pace","value":"slow","text":"x"}')).toBeUndefined()
    expect(parseAppMessage('{"type":"pace"}')).toBeUndefined()
    expect(parseAppMessage('{"type":"pace","value":"slow"}')).toEqual({
      type: 'pace',
      value: 'slow',
    })
  })
})

test('a live call is told its pace firmly; reading aloud keeps its own words', () => {
  expect(withDelivery('Fixed.', { tone: 'calm', pace: 'slow' })).toBe(
    `Fixed.\n${deliveryText({ tone: 'calm' })} ${livePaceText('slow')}`,
  )
  expect(withDelivery('Fixed.', {})).toBe('Fixed.')
  expect(withDelivery('Fixed.')).toBe('Fixed.')
  expect(deliveryText({ pace: 'slow' })).toBe('Speak slowly and deliberately.')
  expect(livePace('openai')).toBe('normal')
  expect(livePace('openai', { pace: 'fast' })).toBe('fast')
  expect(livePace('google', { pace: 'fast' })).toBeUndefined()
})
