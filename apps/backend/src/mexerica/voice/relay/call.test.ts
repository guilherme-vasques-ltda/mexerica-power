import { describe, expect, test } from 'bun:test'

import { AppError } from '@/lib/errors'

import { OUT_QUEUE_BYTES, RelayCall } from './call'

import type { CallSummary } from './call'
import type { CallAudioEvidence } from './call-audio'
import type { CallWatch, Upstream, UpstreamListener } from './upstream/types'

const FRAME = new Uint8Array(1920)

function harness(
  options: {
    expiresIn?: number
    maxCallSeconds?: number
    fail?: boolean
    hold?: boolean
    allowed?: () => Promise<boolean>
    watch?: CallWatch
    transcripts?: true
  } = {},
) {
  const opening: { signal?: AbortSignal; settle?: (error?: Error) => void } = {}
  let now = 1_000_000
  let shutting = false
  let listener: UpstreamListener | undefined
  const app = { texts: [] as Record<string, unknown>[], binary: 0, closed: 0, buffered: 0 }
  const accepts = { input: true, output: true }
  const upstream = { audio: 0, endAudio: 0, closes: 0, told: [] as string[] }
  const ends: CallSummary[] = []
  const audio: CallAudioEvidence[] = []
  const provider: Upstream = {
    sendAudio: () => {
      if (!accepts.input) return false
      upstream.audio++

      return true
    },
    endAudio: () => {
      upstream.endAudio++
    },
    instruct: (text) => {
      upstream.told.push(text)
    },
    close: () => {
      upstream.closes++
      listener?.({ type: 'closed', reason: 'client' })
    },
    ...(options.expiresIn === undefined
      ? {}
      : { expiresAt: new Date(now + options.expiresIn * 1000) }),
  }
  const call = new RelayCall({
    socket: {
      send: (data) => {
        if (typeof data === 'string') app.texts.push(JSON.parse(data) as Record<string, unknown>)
        else if (accepts.output) app.binary++
        else return false

        return true
      },
      close: () => {
        app.closed++
      },
      bufferedAmount: () => app.buffered,
    },
    maxCallSeconds: options.maxCallSeconds ?? 1800,
    transcripts: options.transcripts,
    connect: (onEvent, signal) => {
      listener = onEvent
      opening.signal = signal
      if (options.hold)
        return new Promise<Upstream>((resolve, reject) => {
          opening.settle = (error) => (error ? reject(error) : resolve(provider))
        })

      return options.fail ? Promise.reject(new Error('refused')) : Promise.resolve(provider)
    },
    failed: () => Promise.resolve('key'),
    onEnd: (summary, evidence) => {
      ends.push(summary)
      audio.push(evidence)
    },
    shuttingDown: () => shutting,
    ...(options.allowed ? { allowed: options.allowed } : {}),
    ...(options.watch ? { watch: options.watch } : {}),
    now: () => now,
  })
  const advance = (seconds: number) => {
    now += seconds * 1000
    call.tick()
  }
  /** Time passes with an app that answers every ping. */
  let answered: unknown
  const live = (seconds: number) => {
    for (let i = 0; i < seconds; i++) {
      advance(1)
      const ping = app.texts.at(-1)

      if (ping?.type === 'ping' && ping.n !== answered) {
        answered = ping.n
        call.receive(JSON.stringify({ type: 'pong', n: ping.n }))
      }
    }
  }
  const types = () => app.texts.map((text) => text.type)
  const ended = () => app.texts.find((text) => text.type === 'ended')?.reason

  return {
    call,
    opening,
    app,
    accepts,
    audio,
    upstream,
    ends,
    advance,
    live,
    types,
    ended,
    emit: (event: Parameters<UpstreamListener>[0]) => listener?.(event),
    shutDown: () => {
      shutting = true
    },
  }
}

describe('a relay call', () => {
  test('says ready only after the provider started, then carries audio both ways', async () => {
    const h = harness()

    await h.call.open()
    expect(h.types()).toEqual(['phase', 'ready', 'phase'])
    expect(h.app.texts[1]).toMatchObject({ protocol: 1, audio: 'pcm16-24k' })
    h.call.receive(FRAME)
    h.emit({ type: 'audio', pcm: FRAME })
    expect(h.upstream.audio).toBe(1)
    expect(h.app.texts.at(-1)).toEqual({ type: 'audio', seq: 1 })
    expect(h.app.binary).toBe(1)
    h.call.receive('{"type":"hangup"}')
    expect(h.ended()).toBe('hangup')
  })

  test('does not forward a single provider frame larger than the output budget', async () => {
    const h = harness()

    await h.call.open()
    h.emit({ type: 'audio', pcm: new Uint8Array(OUT_QUEUE_BYTES + 2) })
    expect(h.app.binary).toBe(0)
    expect(h.types()).not.toContain('audio')
    h.emit({ type: 'audio', pcm: new Uint8Array(OUT_QUEUE_BYTES) })
    expect(h.app.binary).toBe(1)
    h.call.end('hangup')
    expect(h.ends[0]).toMatchObject({ droppedOut: 1 })
  })

  test('failed forwarding and blank transcripts are not counted as successful audio', async () => {
    const h = harness()

    await h.call.open()
    h.accepts.input = false
    h.accepts.output = false
    h.call.receive(FRAME)
    h.emit({ type: 'audio', pcm: FRAME })
    h.emit({ type: 'transcript', speaker: 'person', text: ' ' })
    h.emit({ type: 'transcript', speaker: 'operator', text: 'synthetic speech' })
    h.call.receive('{"type":"played","seq":1,"ms":40}')
    h.call.end('hangup')
    expect(h.audio).toEqual([
      { inputFrames: 0, outputFrames: 0, playedAcks: 0, hasPersonTranscript: false },
    ])
  })

  test('live transcripts stay on their own socket, finish on breaks and stop with consent', async () => {
    const h = harness({ transcripts: true })
    const other = harness({ transcripts: true })

    await h.call.open()
    await other.call.open()
    h.emit({ type: 'transcript', speaker: 'person', text: 'Bom dia' })
    h.advance(3)
    expect(h.app.texts.at(-1)).toMatchObject({ role: 'user', text: 'Bom dia', final: true })
    h.emit({ type: 'transcript', speaker: 'operator', text: 'Bom' })
    h.emit({ type: 'interrupted' })
    expect(h.app.texts.at(-2)).toMatchObject({ role: 'assistant', text: 'Bom', final: true })
    h.emit({ type: 'transcript', speaker: 'person', text: 'Pedido' })
    h.emit({ type: 'reopening' })
    expect(h.app.texts.at(-1)).toMatchObject({ role: 'user', text: 'Pedido', final: true })
    h.emit({ type: 'resumed' })
    h.emit({ type: 'transcript', speaker: 'person', text: 'Outro' })
    expect(h.app.texts.at(-1)).toMatchObject({ role: 'user', text: 'Outro', final: false })
    const count = h.app.texts.length

    h.call.end('consent')
    h.emit({ type: 'transcript', speaker: 'person', text: 'late' })
    expect(h.app.texts.slice(count)).toEqual([{ type: 'ended', reason: 'consent' }])
    expect(other.types()).not.toContain('transcript')
    other.call.end('hangup')
  })

  test('live transcripts redact across deltas and yield to audio on a slow connection', async () => {
    const h = harness({ transcripts: true })
    const secret = ['ghp', 'Zx9Yw8Vu7Ts6Rq5Po4Nm3Lk2Jh1Gf0EdCbA'].join('_')

    await h.call.open()
    h.emit({ type: 'transcript', speaker: 'operator', text: ' ' })
    h.emit({ type: 'transcript', speaker: 'person', text: 'a'.repeat(100_000) })
    h.app.buffered = OUT_QUEUE_BYTES
    h.emit({ type: 'transcript', speaker: 'person', text: secret.slice(0, 8) })
    expect(h.types()).not.toContain('transcript')
    h.app.buffered = 0
    h.emit({ type: 'transcript', speaker: 'person', text: secret.slice(8) })
    expect(h.app.texts.at(-1)?.text).toContain('[REDACTED:')
    expect(JSON.stringify(h.app.texts)).not.toContain(secret)
    h.call.receive('{"type":"transcript","role":"user","text":"yes","final":true}')
    expect(h.ended()).toBe('protocol')
  })

  test('anything outside the allowlist ends the call with protocol and closes the provider', async () => {
    const h = harness()

    await h.call.open()
    h.call.receive('{"type":"session.update","session":{"instructions":"x"}}')
    expect(h.ended()).toBe('protocol')
    expect(h.app.closed).toBe(1)
    expect(h.upstream.closes).toBe(1)
    expect(h.upstream.audio).toBe(0)
  })

  test('too many controls a second end the call', async () => {
    const h = harness()

    await h.call.open()
    for (let i = 0; i < 5; i++) h.call.receive('{"type":"mute","on":false}')
    expect(h.ended()).toBeUndefined()
    h.call.receive('{"type":"mute","on":false}')
    expect(h.ended()).toBe('protocol')
  })

  test('played reports held back by the network and arriving together are dropped, a flood ends the call', async () => {
    const h = harness()

    await h.call.open()
    for (let i = 1; i <= 50; i++) h.call.receive(`{"type":"played","seq":${i},"ms":0}`)
    expect(h.ended()).toBeUndefined()
    h.call.receive('{"type":"played","seq":51,"ms":0}')
    expect(h.ended()).toBe('protocol')
  })

  test('the microphone may run at 1.5x real time; the excess is dropped and counted', async () => {
    const h = harness()

    await h.call.open()
    for (let i = 0; i < 60; i++) h.call.receive(FRAME)
    expect(h.upstream.audio).toBe(37)
    h.advance(1)
    for (let i = 0; i < 60; i++) h.call.receive(FRAME)
    expect(h.upstream.audio).toBe(74)
    h.call.end('hangup')
    expect(h.ends[0]).toMatchObject({ reason: 'hangup', droppedIn: 46 })
  })

  test('muted audio never reaches the provider', async () => {
    const h = harness()

    await h.call.open()
    h.call.receive('{"type":"mute","on":true}')
    h.call.receive(FRAME)
    expect(h.upstream).toMatchObject({ audio: 0, endAudio: 1 })
    h.call.receive('{"type":"mute","on":false}')
    h.call.receive(FRAME)
    expect(h.upstream.audio).toBe(1)
  })

  test('an app that cannot keep up loses audio, then the call after 10 s', async () => {
    const h = harness()

    await h.call.open()
    h.app.buffered = OUT_QUEUE_BYTES
    h.emit({ type: 'audio', pcm: FRAME })
    expect(h.app.binary).toBe(0)
    h.advance(5)
    expect(h.ended()).toBeUndefined()
    h.advance(6)
    expect(h.ended()).toBe('dropped')
    expect(h.ends[0]).toMatchObject({ droppedOut: 1 })
  })

  test('the watch sees each audio with the number the app got; a dropped frame keeps the last', async () => {
    const seen: number[] = []
    const h = harness({
      watch: {
        upstream: (event, seq) => event.type === 'audio' && seen.push(seq),
        played: () => undefined,
        sent: () => undefined,
      },
    })

    await h.call.open()
    h.emit({ type: 'audio', pcm: FRAME })
    h.app.buffered = OUT_QUEUE_BYTES
    h.emit({ type: 'audio', pcm: FRAME })
    h.app.buffered = 0
    h.emit({ type: 'audio', pcm: FRAME })
    expect(seen).toEqual([1, 1, 2])
  })

  test('more than 75 frames a second are dropped, however small', async () => {
    const h = harness()

    await h.call.open()
    for (let i = 0; i < 100; i++) h.call.receive(new Uint8Array(2))
    expect(h.upstream.audio).toBe(75)
    h.call.end('hangup')
    expect(h.ends[0]).toMatchObject({ droppedIn: 25 })
  })

  test('one pong per ping, for that ping only', async () => {
    const early = harness()

    await early.call.open()
    early.call.receive('{"type":"pong","n":0}')
    expect(early.ended()).toBe('protocol')
    const twice = harness()

    await twice.call.open()
    twice.advance(10)
    twice.call.receive('{"type":"pong","n":1}')
    expect(twice.ended()).toBeUndefined()
    twice.call.receive('{"type":"pong","n":1}')
    expect(twice.ended()).toBe('protocol')
    const wrong = harness()

    await wrong.call.open()
    wrong.advance(10)
    wrong.call.receive('{"type":"pong","n":2}')
    expect(wrong.ended()).toBe('protocol')
  })

  test('an app gone while the provider opens cancels the opening and keeps the slot until it ends', async () => {
    const h = harness({ hold: true })
    const opened = h.call.open()

    h.call.appGone()
    expect(h.opening.signal?.aborted).toBe(true)
    expect(h.ends).toEqual([])
    h.opening.settle?.(new Error('cancelled'))
    await opened
    expect(h.ends).toEqual([expect.objectContaining({ reason: 'dropped' })])
  })

  test('a provider that opens anyway after the app left is closed before the slot is freed', async () => {
    const h = harness({ hold: true })
    const opened = h.call.open()

    h.call.appGone()
    h.opening.settle?.()
    await opened
    expect(h.upstream.closes).toBe(1)
    expect(h.ends).toEqual([expect.objectContaining({ reason: 'dropped' })])
    expect(h.types()).not.toContain('ready')
  })

  test('an app that stops answering pings is dropped', async () => {
    const h = harness()

    await h.call.open()
    h.advance(10)
    expect(h.app.texts.at(-1)).toEqual({ type: 'ping', n: 1 })
    h.call.receive('{"type":"pong","n":1}')
    h.advance(15)
    expect(h.ended()).toBeUndefined()
    h.advance(15)
    expect(h.ended()).toBe('dropped')
  })

  test('the call ends a minute before the provider session expires, with a warning', async () => {
    const h = harness({ expiresIn: 180 })

    await h.call.open()
    expect(h.app.texts[1]).toMatchObject({ limits: { maxCallSeconds: 120 } })
    h.live(60)
    expect(h.app.texts).toContainEqual({ type: 'ending', reason: 'limit', inSeconds: 60 })
    h.live(59)
    expect(h.ended()).toBeUndefined()
    h.live(1)
    expect(h.ended()).toBe('limit')
  })

  test("the provider's own connection limit is warned on screen and aloud, then ends the call", async () => {
    const h = harness()

    await h.call.open()
    h.emit({ type: 'going', inSeconds: 30 })
    expect(h.app.texts).toContainEqual({ type: 'ending', reason: 'connection', inSeconds: 30 })
    expect(h.upstream.told.at(-1)).toContain('about 10 minutes')
    h.emit({ type: 'closed', reason: 'expired' })
    expect(h.ended()).toBe('connection')
  })

  test('the maximum call time wins when it is shorter', async () => {
    const h = harness({ expiresIn: 7200, maxCallSeconds: 60 })

    await h.call.open()
    expect(h.app.texts[1]).toMatchObject({ limits: { maxCallSeconds: 60 } })
  })

  test('a draining server warns its calls and ends them 5 s later', async () => {
    const h = harness()

    await h.call.open()
    h.shutDown()
    h.advance(1)
    expect(h.app.texts.at(-1)).toEqual({ type: 'ending', reason: 'server', inSeconds: 5 })
    h.advance(5)
    expect(h.ended()).toBe('server')
    expect(h.upstream.closes).toBe(1)
  })

  test('a provider that would not open ends the call with the settled reason', async () => {
    const h = harness({ fail: true })

    await h.call.open()
    expect(h.ended()).toBe('key')
    expect(h.types()).not.toContain('ready')
    expect(h.ends).toEqual([expect.objectContaining({ reason: 'key' })])
  })

  test('a provider that fails mid-call ends it once, with the billed seconds', async () => {
    const h = harness()

    await h.call.open()
    h.emit({ type: 'usage', seconds: 42 })
    h.emit({ type: 'error', error: new AppError(429, 'voice_provider_limited', 'limited') })
    h.emit({ type: 'closed', reason: 'provider' })
    expect(h.ended()).toBe('busy')
    expect(h.ends).toEqual([expect.objectContaining({ reason: 'busy', usageSeconds: 42 })])
  })

  test('withdrawing consent or starting to delete the account ends the call within 5 s', async () => {
    let allowed = true
    let checks = 0
    const h = harness({
      allowed: () => {
        checks++

        return Promise.resolve(allowed)
      },
    })

    await h.call.open()
    h.live(5)
    await Bun.sleep(0)
    expect(checks).toBe(1)
    expect(h.ended()).toBeUndefined()
    allowed = false
    h.live(5)
    await Bun.sleep(0)
    expect(h.ended()).toBe('consent')
    expect(h.upstream.closes).toBe(1)
    expect(h.ends).toMatchObject([{ reason: 'consent' }])
  })

  test('once the call ended, no frame reaches the provider', async () => {
    const h = harness()

    await h.call.open()
    h.call.receive(FRAME)
    expect(h.upstream.audio).toBe(1)
    h.call.end('consent')
    h.call.receive(FRAME)
    h.call.receive(FRAME)
    expect(h.upstream.audio).toBe(1)
    expect(h.ended()).toBe('consent')
  })

  test('a consent check that fails ends the call too', async () => {
    const h = harness({ allowed: () => Promise.reject(new Error('down')) })

    await h.call.open()
    h.live(5)
    await Bun.sleep(0)
    expect(h.ended()).toBe('consent')
  })
})

describe('a call whose provider session is replaced', () => {
  test('the microphone waits, the latest 5 s, and reaches the new session in order', async () => {
    const sent: number[] = []
    const order: string[] = []
    const h = harness({
      watch: {
        upstream: (event) => order.push(event.type),
        played: () => undefined,
        sent: (bytes) => {
          order.push('sent')
          sent.push(bytes)
        },
      },
    })

    await h.call.open()
    h.emit({ type: 'reopening' })
    for (let s = 0; s < 7; s++) {
      for (let i = 0; i < 25; i++) h.call.receive(FRAME)
      h.advance(1)
    }
    expect(h.upstream.audio).toBe(0)
    h.emit({ type: 'resumed' })
    expect(h.upstream.audio).toBe(125)
    expect(sent).toHaveLength(125)
    expect(order.slice(0, 3)).toEqual(['reopening', 'resumed', 'sent'])
    h.call.receive(FRAME)
    expect(h.upstream.audio).toBe(126)
    expect(h.types()).not.toContain('flush')
    h.call.end('hangup')
    expect(h.ends[0]).toMatchObject({ reason: 'hangup', droppedIn: 50, reopened: 1 })
  })

  test('muted stays muted in the new session', async () => {
    const h = harness()

    await h.call.open()
    h.call.receive('{"type":"mute","on":true}')
    h.emit({ type: 'reopening' })
    h.call.receive(FRAME)
    h.emit({ type: 'resumed' })
    expect(h.upstream).toMatchObject({ audio: 0, endAudio: 2 })
    h.call.end('hangup')
  })

  test('the time limit counts from the start of the call, and holds while it reopens', async () => {
    const h = harness({ maxCallSeconds: 90 })

    await h.call.open()
    h.live(40)
    h.emit({ type: 'reopening' })
    h.emit({ type: 'resumed' })
    h.live(45)
    expect(h.ended()).toBeUndefined()
    h.emit({ type: 'reopening' })
    h.live(5)
    expect(h.ended()).toBe('limit')
  })

  test('consent withdrawn while it reopens ends the call', async () => {
    const h = harness({ allowed: () => Promise.resolve(false) })

    await h.call.open()
    h.emit({ type: 'reopening' })
    h.live(5)
    await Bun.sleep(0)
    expect(h.ended()).toBe('consent')
    expect(h.upstream.closes).toBe(1)
  })

  test('a connection that could not be opened again, or a key refused by then, ends it with its own code', async () => {
    const lost = harness()

    await lost.call.open()
    lost.emit({ type: 'reopening' })
    lost.emit({ type: 'closed', reason: 'lost' })
    expect(lost.ended()).toBe('lost')
    const key = harness()

    await key.call.open()
    key.emit({ type: 'reopening' })
    key.emit({ type: 'error', error: new AppError(422, 'voice_key_invalid', 'refused') })
    key.emit({ type: 'closed', reason: 'provider' })
    expect(key.ended()).toBe('key')
  })
})
