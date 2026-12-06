import assert from 'node:assert/strict'
import { test } from 'node:test'

import { RelayPlayer, pcm16ToFloat } from './audio.ts'
import { LiveCall } from './call.ts'

import type { RelayAppMessage, RelayEvent } from '../relay-contract.ts'
import type { PlayerContext } from './audio.ts'
import type { CallState } from './state.ts'

function harness(openFails = false) {
  const sent: RelayAppMessage[] = []
  const played: [string, number][] = []
  const states: CallState[] = []
  let listener = (_key: string, _event: RelayEvent): void => undefined
  let frame = (_pcm: Uint8Array): void => undefined
  let closed = 0
  let hungUp = 0
  const call = new LiveCall({
    key: 'k',
    request: { sessionId: 's1', provider: 'openai', language: 'en' },
    bridge: {
      start: async () => undefined,
      send: async (_key, message) => {
        sent.push(message)
      },
      hangup: async () => {
        hungUp++
      },
      events: (next) => {
        listener = next

        return () => {
          listener = (_key: string, _event: RelayEvent): void => undefined
        }
      },
    },
    openAudio: async (onFrame) => {
      if (openFails) throw new Error('denied')
      frame = onFrame

      return {
        player: {
          play: (seq) => played.push(['play', seq]),
          flush: (seq) => played.push(['flush', seq]),
        },
        close: () => {
          closed++
        },
      }
    },
    onChange: (state) => states.push(state),
  })

  return {
    call,
    sent,
    played,
    states,
    say: (event: RelayEvent, key = 'k') => listener(key, event),
    speak: () => frame(new Uint8Array(1920)),
    closed: () => closed,
    hungUp: () => hungUp,
  }
}

test('the microphone goes out only once the call is live and not muted', async () => {
  const h = harness()

  await h.call.start()
  h.speak()
  assert.equal(h.sent.length, 0)
  h.say({ type: 'phase', name: 'live' })
  h.speak()
  h.call.setMuted(true)
  h.speak()
  assert.deepEqual(
    h.sent.map((message) => message.type),
    ['audio', 'mute'],
  )
  assert.equal(h.call.current.phase, 'live')
})

test("the Bot's voice plays and flushes; a warning shows, then clears; another call is ignored", async () => {
  const h = harness()

  await h.call.start()
  h.say({ type: 'audio', seq: 1, pcm: new Uint8Array(4) })
  h.say({ type: 'audio', seq: 9, pcm: new Uint8Array(4) }, 'other')
  h.say({ type: 'flush', seq: 1 })
  assert.deepEqual(h.played, [
    ['play', 1],
    ['flush', 1],
  ])
  h.say({ type: 'ending', reason: 'silence', inSeconds: 10 })
  assert.deepEqual(h.call.current.ending, { reason: 'silence', inSeconds: 10 })
  h.say({ type: 'ending_cancelled' })
  assert.equal(h.call.current.ending, undefined)
  h.say({ type: 'card', id: 'c', canAllowByVoice: false })
  assert.equal(h.call.current.card, true)
  h.say({ type: 'ended', reason: 'goodbye' })
  assert.equal(h.call.current.phase, 'ended')
  assert.equal(h.call.current.ended, 'goodbye')
  assert.equal(h.closed(), 1)
})

test('hanging up tells the server and stops here at once', async () => {
  const h = harness()

  await h.call.start()
  h.call.end()
  h.call.end()
  assert.equal(h.hungUp(), 1)
  assert.equal(h.call.current.ended, 'hangup')
  assert.equal(h.closed(), 1)
})

test('a microphone that will not open ends the call before the server is asked', async () => {
  const h = harness(true)

  await h.call.start()
  assert.equal(h.call.current.ended, 'microphone')
})

function fakeContext() {
  const sources: { at: number; stopped: boolean; end: () => void }[] = []
  const ctx = {
    currentTime: 0,
    destination: {} as AudioNode,
    createBuffer: () => ({ copyToChannel: () => undefined }) as unknown as AudioBuffer,
    createBufferSource: () => {
      const source = {
        buffer: null,
        onended: null as (() => void) | null,
        connect: () => undefined,
        start: (at: number) => {
          entry.at = at
        },
        stop: () => {
          entry.stopped = true
        },
      }
      const entry = { at: 0, stopped: false, end: () => source.onended?.() }

      sources.push(entry)

      return source
    },
  } satisfies PlayerContext

  return { ctx, sources }
}

test('chunks play back to back, report what played, and a flush stops them up to its number', () => {
  const { ctx, sources } = fakeContext()
  const reports: [number, number][] = []
  let now = 0
  const player = new RelayPlayer(
    ctx,
    (seq, ms) => reports.push([seq, ms]),
    () => now,
  )
  const chunk = new Uint8Array(2400 * 2)

  player.play(1, chunk)
  player.play(2, chunk)
  player.play(3, chunk)
  assert.equal(sources[1]?.at, (sources[0]?.at ?? 0) + 0.1)
  sources[0]?.end()
  now = 50
  // Within 150 ms of the last report, with more still playing, it waits.
  sources[1]?.end()
  assert.deepEqual(reports, [[1, 100]])
  player.flush(3)
  assert.equal(sources[2]?.stopped, true)
  player.play(3, chunk)
  assert.equal(sources.length, 3)
  player.play(4, chunk)
  sources[3]?.end()
  assert.deepEqual(reports, [
    [1, 100],
    [4, 100],
  ])
})

test('PCM16 little endian reads as samples between -1 and 1', () => {
  assert.deepEqual(
    [...pcm16ToFloat(new Uint8Array([0x00, 0x80, 0xff, 0x7f, 0, 0]))],
    [-1, 0x7fff / 0x8000, 0],
  )
})
