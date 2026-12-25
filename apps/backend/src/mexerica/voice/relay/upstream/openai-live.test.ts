import { expect, setSystemTime, test } from 'bun:test'

import { keyInDoubt } from '../../provider-socket'

import { startOpenAILive } from './openai-live'
import { OPENAI_LIVE_FRAME_MAX } from './openai-live-messages'

import type { OpenProviderSocket } from '../../provider-socket'
import type { UpstreamEvent } from './types'

const KEY = 'fixture-key-openai-0123456789abcdef'
const PCM = new Uint8Array(1920).fill(7)

/** A GPT-Live socket the test drives by hand: what the server sent, and what the provider says. */
function fakeGptLive(onStart: 'start' | 'error' | 'silent' = 'start') {
  const listeners = new Map<string, ((event: { data?: unknown }) => void)[]>()
  const peer = {
    url: '',
    headers: {} as Record<string, string>,
    sent: [] as Record<string, unknown>[],
    bufferedAmount: 0,
    closed: 0,
    say: (data: unknown) => listeners.get('message')?.forEach((listener) => listener({ data })),
    hangUp: () => listeners.get('close')?.forEach((listener) => listener({})),
  }
  const open: OpenProviderSocket = (url, headers) => {
    peer.url = url
    peer.headers = headers
    queueMicrotask(() => listeners.get('open')?.forEach((listener) => listener({})))

    return {
      get bufferedAmount() {
        return peer.bufferedAmount
      },
      addEventListener: (type, listener) =>
        listeners.set(type, [...(listeners.get(type) ?? []), listener]),
      send: (data) => {
        const event = JSON.parse(data) as Record<string, unknown>

        peer.sent.push(event)
        if (event.type !== 'session.start' || onStart === 'silent') return
        queueMicrotask(() =>
          peer.say(
            JSON.stringify(
              onStart === 'error'
                ? { type: 'error', error: { code: 'invalid_api_key', message: `bad ${KEY}` } }
                : { type: 'session.started', session: { id: 'live_1', expires_at: 2_000_000_000 } },
            ),
          ),
        )
      },
      close: () => {
        peer.closed++
        peer.hangUp()
      },
    }
  }

  return { open, peer }
}

async function started(onStart: 'start' | 'error' | 'silent' = 'start') {
  const fake = fakeGptLive(onStart)
  const events: UpstreamEvent[] = []
  const upstream = await startOpenAILive({
    key: KEY,
    model: 'gpt-live-1.1',
    voice: 'marin',
    instructions: 'Fixed server text.',
    onEvent: (event) => events.push(event),
    open: fake.open,
    timeoutMs: 200,
  })

  return { ...fake, events, upstream }
}

test('one fixed session.start with store off, the key only in the Authorization header', async () => {
  const { peer, upstream } = await started()

  expect(peer.url).toBe('wss://api.openai.com/v1/live/sessions')
  expect(peer.headers).toEqual({ Authorization: `Bearer ${KEY}` })
  expect(peer.sent).toEqual([
    {
      type: 'session.start',
      session: {
        model: 'gpt-live-1.1',
        instructions: 'Fixed server text.',
        audio: { format: { type: 'audio/pcm', rate: 24000 }, output: { voice: 'marin' } },
        delegation: { type: 'client', acknowledgement_delay_ms: 300 },
        store: false,
      },
    },
  ])
  expect(upstream.expiresAt).toEqual(new Date(2_000_000_000 * 1000))
})

test('a refused start fails with our code and never the provider text', async () => {
  const error = await started('error').catch((caught: unknown) => caught)

  expect(error).toMatchObject({ code: 'voice_provider_unreachable' })
  expect(keyInDoubt(error)).toBe(true)
  expect(JSON.stringify(error)).not.toContain(KEY)
  expect((error as Error).message).not.toContain(KEY)
})

test('a provider that never starts fails after the timeout', async () => {
  expect(await started('silent').catch((caught: unknown) => caught)).toMatchObject({
    code: 'voice_provider_unreachable',
  })
})

test('audio goes as append, mute and unmute follow the microphone', async () => {
  const { peer, upstream } = await started()

  expect(upstream.sendAudio(PCM)).toBe(true)
  upstream.endAudio()
  upstream.sendAudio(PCM)
  expect(peer.sent.slice(1).map((event) => event.type)).toEqual([
    'session.input_audio.append',
    'session.input_audio.mute',
    'session.input_audio.unmute',
    'session.input_audio.append',
  ])
  expect(peer.sent[1]).toEqual({
    type: 'session.input_audio.append',
    audio: Buffer.from(PCM).toString('base64'),
  })
})

test('a provider socket over 5 s behind drops frames, then the call', async () => {
  const { peer, upstream, events } = await started()

  peer.bufferedAmount = 24_000 * 2 * 5 * 2
  for (let i = 0; i < 3; i++) expect(upstream.sendAudio(PCM)).toBe(false)
  expect(events).toEqual([])
  upstream.sendAudio(PCM)
  expect(events).toEqual([{ type: 'closed', reason: 'dropped' }])
  expect(peer.sent.filter((event) => event.type === 'session.input_audio.append')).toEqual([])
})

test('provider events become neutral ones; repeats and unknown events are skipped', async () => {
  const { peer, events } = await started()
  const audio = Buffer.from(PCM).toString('base64')

  peer.say(JSON.stringify({ event_id: 'e1', type: 'session.output_audio.delta', delta: audio }))
  peer.say(JSON.stringify({ event_id: 'e1', type: 'session.output_audio.delta', delta: audio }))
  peer.say(JSON.stringify({ type: 'session.input_transcript.delta', delta: 'oi' }))
  peer.say(JSON.stringify({ type: 'session.output_transcript.delta', delta: 'olá' }))
  peer.say(JSON.stringify({ type: 'response.output_audio.delta', delta: audio }))
  peer.say(JSON.stringify({ type: 'session.usage.updated', usage: { seconds: 12 } }))
  expect(events).toEqual([
    { type: 'audio', pcm: Buffer.from(PCM) },
    { type: 'transcript', speaker: 'person', text: 'oi' },
    { type: 'transcript', speaker: 'operator', text: 'olá' },
    { type: 'usage', seconds: 12 },
  ])
})

test('the silence it streams between its words is no audio, past a short pause', async () => {
  const { peer, events } = await started()
  const say = (pcm: Uint8Array) =>
    peer.say(
      JSON.stringify({
        type: 'session.output_audio.delta',
        delta: Buffer.from(pcm).toString('base64'),
      }),
    )
  const quiet = new Uint8Array(4_800)

  for (let i = 0; i < 20; i++) say(quiet)
  expect(events).toEqual([])
  say(PCM)
  for (let i = 0; i < 20; i++) say(quiet)
  // The voice, then 200 ms of silence.
  expect(events).toHaveLength(3)
  say(PCM)
  expect(events).toHaveLength(4)
})

test('an oversized provider message ends the call', async () => {
  const { peer, events } = await started()

  peer.say('x'.repeat(OPENAI_LIVE_FRAME_MAX + 1))
  expect(events.at(-1)).toEqual({ type: 'closed', reason: 'provider' })
})

test('close sends session.close and waits for session.closed and its billed seconds', async () => {
  const { peer, upstream, events } = await started()

  upstream.close()
  expect(peer.sent.at(-1)).toEqual({ type: 'session.close' })
  expect(peer.closed).toBe(0)
  peer.say(JSON.stringify({ type: 'session.closed', usage: { seconds: 30 } }))
  expect(events).toEqual([
    { type: 'usage', seconds: 30 },
    { type: 'closed', reason: 'client' },
  ])
  expect(peer.closed).toBe(1)
  expect(upstream.sendAudio(PCM)).toBe(false)
})

test('a provider error mid-call ends it with our code, never its text', async () => {
  const { peer, events } = await started()

  peer.say(JSON.stringify({ type: 'error', error: { code: 'rate_limit_exceeded', message: KEY } }))
  expect(events).toEqual([
    { type: 'error', error: expect.objectContaining({ code: 'voice_provider_limited' }) },
    { type: 'closed', reason: 'provider' },
  ])
  expect(JSON.stringify(events)).not.toContain(KEY)
})

test('an adjustment is confirmed by its own id; one the provider refuses never ends the call', async () => {
  const { peer, events, upstream } = await started()
  const taken = upstream.adjust?.('Speak slowly.' as never)
  const refused = upstream.adjust?.('Speak fast.' as never)

  expect(peer.sent.at(-2)).toEqual({
    type: 'session.instructions.append',
    event_id: taken,
    content: 'Speak slowly.',
    delegation_id: null,
  })
  peer.say(JSON.stringify({ type: 'session.instructions.appended', client_event_id: taken }))
  peer.say(
    JSON.stringify({ type: 'error', error: { code: 'invalid_value', client_event_id: refused } }),
  )
  // Another note of the server, such as the warning before the end, is nobody's adjustment.
  peer.say(JSON.stringify({ type: 'session.instructions.appended', client_event_id: 'evt_other' }))
  expect(events).toEqual([
    { type: 'adjusted', clientEventId: taken ?? '', applied: true },
    { type: 'adjusted', clientEventId: refused ?? '', applied: false },
  ])
  expect(peer.closed).toBe(0)
  peer.say(
    JSON.stringify({ type: 'error', error: { code: 'server_error', client_event_id: refused } }),
  )
  expect(events.at(-1)).toEqual({ type: 'closed', reason: 'provider' })
})

test('a queue that does not move for 1.5 s is a stalled connection: the session is left at once', async () => {
  const { peer, events, upstream } = await started()

  try {
    setSystemTime(new Date(1_000_000))
    upstream.sendAudio(PCM)
    peer.bufferedAmount = 5_000
    upstream.sendAudio(PCM)
    setSystemTime(new Date(1_001_400))
    expect(upstream.sendAudio(PCM)).toBe(true)
    expect(events).toEqual([])
    setSystemTime(new Date(1_001_500))
    expect(upstream.sendAudio(PCM)).toBe(false)
  } finally {
    setSystemTime()
  }
  expect(events).toEqual([{ type: 'closed', reason: 'dropped' }])
  expect(peer.sent.at(-1)).toEqual({ type: 'session.close' })
  expect(peer.closed).toBe(1)
})

test('a slow connection that still moves is not a stalled one', async () => {
  const { peer, events, upstream } = await started()

  try {
    for (let i = 0; i < 40; i++) {
      setSystemTime(new Date(1_000_000 + i * 100))
      peer.bufferedAmount = 9_000 - i
      expect(upstream.sendAudio(PCM)).toBe(true)
    }
  } finally {
    setSystemTime()
  }
  expect(events).toEqual([])
})

test('the socket opens while the instructions are put together, and the session starts once they are there', async () => {
  const { open, peer } = fakeGptLive()
  let give: (text: string) => void = () => {}
  const opening = startOpenAILive({
    key: KEY,
    model: 'gpt-live-1.1',
    voice: 'marin',
    instructions: new Promise<string>((resolve) => {
      give = resolve
    }),
    onEvent: () => {},
    open,
    timeoutMs: 200,
  })

  await Bun.sleep(5)
  expect(peer.url).not.toBe('')
  expect(peer.sent).toEqual([])
  give('Fixed server text.')
  await opening
  expect(peer.sent[0]).toMatchObject({ session: { instructions: 'Fixed server text.' } })
})

test('a socket lost while the instructions are put together ends the opening', async () => {
  const { open, peer } = fakeGptLive()
  const opening = startOpenAILive({
    key: KEY,
    model: 'gpt-live-1.1',
    voice: 'marin',
    instructions: new Promise<string>(() => {}),
    onEvent: () => {},
    open,
    timeoutMs: 200,
  }).catch((error: unknown) => error)

  await Bun.sleep(5)
  peer.hangUp()
  expect(await opening).toMatchObject({ code: 'voice_provider_unreachable' })
  expect(peer.sent).toEqual([])
})
