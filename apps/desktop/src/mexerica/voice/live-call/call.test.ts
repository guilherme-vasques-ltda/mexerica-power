import assert from 'node:assert/strict'
import { test } from 'node:test'

import { MicrophoneMissingError } from '../microphone.ts'

import { RelayPlayer, pcm16ToFloat } from './audio.ts'
import { LiveCall } from './call.ts'

import type { RelayAppMessage, RelayEvent } from '../relay-contract.ts'
import type { PlayerContext } from './audio.ts'
import type { CallState } from './state.ts'

function harness({
  openFails = false,
  startFails = false,
  sendFails = false,
}: { openFails?: boolean | Error; startFails?: boolean; sendFails?: boolean } = {}) {
  const sent: RelayAppMessage[] = []
  const played: [string, number][] = []
  const states: CallState[] = []
  let listener = (_key: string, _event: RelayEvent): void => undefined
  let frame = (_pcm: Uint8Array): void => undefined
  let closed = 0
  let hungUp = 0
  let opened = 0
  let unplug = (): void => undefined
  const call = new LiveCall({
    key: 'k',
    request: { sessionId: 's1', provider: 'openai', language: 'en' },
    bridge: {
      start: async () => {
        if (startFails) throw new Error('voice_relay_busy')
      },
      send: async (_key, message) => {
        if (sendFails) throw new Error('gone')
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
    openAudio: async (onFrame, _report, gone) => {
      opened++
      if (openFails) throw openFails === true ? new Error('denied') : openFails
      frame = onFrame
      unplug = gone

      return {
        player: {
          play: (seq) => played.push(['play', seq]),
          flush: (seq) => played.push(['flush', seq]),
          stop: () => undefined,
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
    opened: () => opened,
    unplug: () => unplug(),
    /** The server says the call is ready, and the microphone has had its turn to open. */
    ready: async () => {
      listener('k', { type: 'ready', maxCallSeconds: 1800 })
      await new Promise((resolve) => setImmediate(resolve))
    },
  }
}

test('the microphone opens only after the server is ready', async () => {
  const h = harness()

  await h.call.start()
  assert.equal(h.opened(), 0)
  await h.ready()
  assert.equal(h.opened(), 1)
  h.say({ type: 'phase', name: 'live' })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(h.opened(), 1)
})

test('a live phase without ready first opens nothing', async () => {
  const h = harness()

  await h.call.start()
  h.say({ type: 'phase', name: 'live' })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(h.opened(), 0)
  h.speak()
  assert.equal(h.sent.length, 0)
})

test('a call the server refuses never opens the microphone', async () => {
  const h = harness({ startFails: true })

  await h.call.start()
  assert.equal(h.opened(), 0)
  assert.equal(h.call.current.ended, 'other')
})

test("the Bot's voice that comes while the speaker opens plays once it is open", async () => {
  const h = harness()

  await h.call.start()
  h.say({ type: 'ready', maxCallSeconds: 1800 })
  h.say({ type: 'audio', seq: 1, pcm: new Uint8Array(4) })
  assert.deepEqual(h.played, [])
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(h.played, [['play', 1]])
})

test('the microphone goes out only once the call is live and not muted', async () => {
  const h = harness()

  await h.call.start()
  await h.ready()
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
  await h.ready()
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

test('a pace is in use only once the server says so; a refused one goes back', async () => {
  const h = harness()
  const kept: string[] = []

  await h.call.start()
  h.call.setPace('slow')
  h.say({ type: 'ready', maxCallSeconds: 1800, pace: 'normal' })
  h.say({ type: 'phase', name: 'live' })
  h.call.setPace('normal')
  assert.deepEqual(h.sent, [])
  h.call.setPace('slow', () => kept.push('slow'))
  h.call.setPace('fast', () => kept.push('fast'))
  assert.deepEqual(h.sent, [{ type: 'pace', value: 'slow' }])
  assert.deepEqual(h.call.current.pace, { current: 'normal', asked: 'slow' })
  assert.deepEqual(kept, [])
  h.say({ type: 'pace', value: 'slow', applied: true })
  assert.deepEqual(h.call.current.pace, { current: 'slow' })
  assert.deepEqual(kept, ['slow'])
  h.call.setPace('fast', () => kept.push('fast'))
  h.say({ type: 'pace', value: 'fast', applied: false })
  assert.deepEqual(h.call.current.pace, { current: 'slow', refused: true })
  assert.deepEqual(kept, ['slow'])
  assert.equal(h.call.current.phase, 'live')
})

test('a late answer to the pace asked before is not taken for the one asked now', async () => {
  const h = harness()
  const kept: string[] = []

  await h.call.start()
  h.say({ type: 'ready', maxCallSeconds: 1800, pace: 'normal' })
  h.say({ type: 'phase', name: 'live' })
  h.call.setPace('slow', () => kept.push('slow'))
  h.say({ type: 'pace', value: 'slow', applied: false })
  h.call.setPace('fast', () => kept.push('fast'))
  h.say({ type: 'pace', value: 'slow', applied: true })
  assert.deepEqual(h.call.current.pace, { current: 'slow', asked: 'fast' })
  assert.deepEqual(kept, [])
  h.say({ type: 'pace', value: 'fast', applied: false })
  assert.deepEqual(h.call.current.pace, { current: 'slow', refused: true })
  assert.deepEqual(kept, [])
})

test('a server that offers no pace is never sent one', async () => {
  const h = harness()

  await h.call.start()
  await h.ready()
  h.say({ type: 'phase', name: 'live' })
  h.call.setPace('slow')
  assert.deepEqual(h.sent, [])
  assert.equal(h.call.current.pace, undefined)
})

test('a pace that could not be sent goes back, and the call goes on', async () => {
  const h = harness({ sendFails: true })

  await h.call.start()
  h.say({ type: 'ready', maxCallSeconds: 1800, pace: 'normal' })
  h.say({ type: 'phase', name: 'live' })
  h.call.setPace('slow')
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(h.call.current.pace, { current: 'normal', refused: true })
  assert.equal(h.call.current.phase, 'live')
})

test('hanging up tells the server and stops here at once', async () => {
  const h = harness()

  await h.call.start()
  await h.ready()
  h.call.end()
  h.call.end()
  assert.equal(h.hungUp(), 1)
  assert.equal(h.call.current.ended, 'hangup')
  assert.equal(h.closed(), 1)
})

test('a microphone that will not open ends the call and hangs up on the server', async () => {
  const h = harness({ openFails: true })

  await h.call.start()
  await h.ready()
  assert.equal(h.call.current.ended, 'microphone')
  assert.equal(h.hungUp(), 1)
})

test('a chosen microphone that is away, or goes away in the call, ends it with its own reason', async () => {
  const away = harness({ openFails: new MicrophoneMissingError() })

  await away.call.start()
  await away.ready()
  assert.equal(away.call.current.ended, 'microphone_missing')
  assert.equal(away.hungUp(), 1)

  const lost = harness()

  await lost.call.start()
  await lost.ready()
  lost.unplug()
  lost.unplug()
  assert.equal(lost.call.current.ended, 'microphone_missing')
  assert.deepEqual([lost.hungUp(), lost.closed()], [1, 1])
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

/** A clock the test moves by hand, with the tasks waiting on it. */
function fakeClock() {
  const clock = {
    now: 0,
    tasks: [] as { at: number; task: () => void }[],
    schedule: (task: () => void, ms: number) => {
      const entry = { at: clock.now + ms, task }

      clock.tasks.push(entry)

      return () => {
        clock.tasks = clock.tasks.filter((other) => other !== entry)
      }
    },
    advance: (ms: number) => {
      clock.now += ms
      for (const entry of clock.tasks.filter((other) => other.at <= clock.now)) {
        clock.tasks = clock.tasks.filter((other) => other !== entry)
        entry.task()
      }
    },
  }

  return clock
}

test('chunks play back to back, report what played, and a flush stops them up to its number', () => {
  const { ctx, sources } = fakeContext()
  const reports: [number, number][] = []
  const clock = fakeClock()
  const player = new RelayPlayer(
    ctx,
    (seq, ms) => reports.push([seq, ms]),
    () => clock.now,
    clock.schedule,
  )
  const chunk = new Uint8Array(2400 * 2)

  player.play(1, chunk)
  player.play(2, chunk)
  player.play(3, chunk)
  assert.equal(sources[1]?.at, (sources[0]?.at ?? 0) + 0.1)
  sources[0]?.end()
  clock.advance(50)
  // Within 125 ms of the last report, it waits.
  sources[1]?.end()
  assert.deepEqual(reports, [[1, 100]])
  player.flush(3)
  assert.equal(sources[2]?.stopped, true)
  player.play(3, chunk)
  assert.equal(sources.length, 3)
  player.play(4, chunk)
  // The queue is empty now, and the report still waits for its time; only the latest goes.
  sources[3]?.end()
  assert.deepEqual(reports, [[1, 100]])
  clock.advance(75)
  assert.deepEqual(reports, [
    [1, 100],
    [4, 100],
  ])
})

test('a burst of chunks never reports played more than 10 times a second', () => {
  const { ctx, sources } = fakeContext()
  const times: number[] = []
  const seqs: number[] = []
  const clock = fakeClock()
  const player = new RelayPlayer(
    ctx,
    (seq) => {
      times.push(clock.now)
      seqs.push(seq)
    },
    () => clock.now,
    clock.schedule,
  )
  const chunk = new Uint8Array(48)

  for (let seq = 1; seq <= 200; seq++) player.play(seq, chunk)
  // Two chunks end every 10 ms, then the queue empties and a flush comes.
  for (let i = 0; i < 200; i += 2) {
    sources[i]?.end()
    sources[i + 1]?.end()
    clock.advance(10)
  }
  player.flush(200)
  clock.advance(1000)
  for (let i = 1; i < times.length; i++) {
    assert.ok((times[i] ?? 0) - (times[i - 1] ?? 0) >= 125, String(times))
  }
  for (const at of times) assert.ok(times.filter((t) => t > at - 1000 && t <= at).length <= 10)
  assert.equal(seqs.at(-1), 200)
  assert.equal(clock.tasks.length, 0)
})

test('a report still waiting is dropped when the call ends', () => {
  const { ctx, sources } = fakeContext()
  const seqs: number[] = []
  const clock = fakeClock()
  const player = new RelayPlayer(
    ctx,
    (seq) => seqs.push(seq),
    () => clock.now,
    clock.schedule,
  )

  player.play(1, new Uint8Array(48))
  player.play(2, new Uint8Array(48))
  sources[0]?.end()
  sources[1]?.end()
  player.stop()
  clock.advance(1000)
  assert.deepEqual(seqs, [1])
})

test('PCM16 little endian reads as samples between -1 and 1', () => {
  assert.deepEqual(
    [...pcm16ToFloat(new Uint8Array([0x00, 0x80, 0xff, 0x7f, 0, 0]))],
    [-1, 0x7fff / 0x8000, 0],
  )
})
