import { expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'

import { isOpenAILiveModel, REALTIME_VOICES } from './live-catalog'
import { callLanguage } from './preview-sentence'
import { VOICE_REALTIME_READS_PER_HOUR } from './realtime-routes'
import { createMexericaVoiceRoutes } from './routes'
import { fakeLiveSocket, geminiLiveSays, gptLiveSays, memoryDeps } from './test-doubles'

import type { OpenProviderSocket } from './provider-socket'
import type { SentEvent } from './test-doubles'
import type { MexericaVoiceSettings } from '@/config/mexerica-voice'

const person = new ObjectId().toHexString()

useIdentity({
  authenticateToken: (token) =>
    Promise.resolve(
      token === 'fixture-person' ? { user: { id: person }, sessionId: 'fixture-app' } : null,
    ),
})

const on: MexericaVoiceSettings = {
  enabled: true,
  realtime: true,
  realtimeProviders: ['openai', 'google'],
  tts: false,
  stt: false,
  maxCallSeconds: 1800,
  silenceSeconds: 60,
  silenceMaxSeconds: 300,
  maxCalls: 20,
  maxCallsPerPerson: 1,
}
const KEY = 'fixture-key-0123456789abcdefghij'
const GOOGLE = 'https://generativelanguage.googleapis.com/v1beta'
const PCM = new Uint8Array([1, 2, 3, 4])
const MODELS = {
  data: [
    { id: 'gpt-live-1', created: 300 },
    { id: 'gpt-live-1.1', created: 100 },
    { id: 'gpt-live-1.2', created: 90 },
    { id: 'gpt-realtime-2.1', created: 400 },
    { id: 'gpt-realtime', created: 200 },
    { id: 'gpt-4o-transcribe', created: 500 },
    { id: 'gpt-5', created: 600 },
  ],
}
const GOOGLE_MODELS = {
  models: [
    { name: 'models/gemini-3.8-live' },
    { name: 'models/gemini-4-live' },
    { name: 'models/gemini-live-1' },
    { name: 'models/gemini-3.8-flash-tts' },
    { name: 'models/gemini-4-live-translate' },
  ],
}
const GOOGLE_VOICES = {
  voices: [
    { type: 'prebuilt', id: 'Puck' },
    { type: 'prebuilt', id: 'Kore' },
    { type: 'prebuilt', id: 'Someone-New' },
  ],
}

/** The provider's lists, as each provider answers them. */
function listAnswer(url: string): Response | undefined {
  if (url === 'https://api.openai.com/v1/models') return Response.json(MODELS)
  if (url.startsWith(`${GOOGLE}/models`)) return Response.json(GOOGLE_MODELS)
  if (url.startsWith(`${GOOGLE}/voices`)) return Response.json(GOOGLE_VOICES)

  return undefined
}

const headersOf = (call?: { init?: RequestInit }) =>
  (call?.init?.headers ?? {}) as Record<string, string>

function harness(
  answer: (url: string, init?: RequestInit) => Response = () => new Response('{}'),
  settings = on,
) {
  const calls: { url: string; init?: RequestInit }[] = []
  const deps = memoryDeps({
    upstream: (input, init) => {
      calls.push({ url: input, init })

      return Promise.resolve(listAnswer(input) ?? answer(input, init))
    },
  })
  const app = createMexericaVoiceRoutes(settings, deps).onError(errorHandler)
  const send = (method: string, path: string, body?: unknown, token = 'fixture-person') =>
    app.request(path, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })

  const raw = (method: string, path: string, body: string) =>
    app.request(path, {
      method,
      headers: { Authorization: 'Bearer fixture-person', 'Content-Type': 'application/json' },
      body,
    })

  return { app, calls, deps, send, raw }
}

const optionsOf = async (res: Response) =>
  ((await res.json()) as { options: Record<string, unknown> }).options

const sentOf = (sent: SentEvent[], type: string) => sent.filter((event) => event.type === type)

test('the offer never lists live calls, with the live switch on or off', async () => {
  const read = async (settings: MexericaVoiceSettings) =>
    (await (await harness(undefined, settings).send('GET', '/capabilities')).json()) as {
      voice: { call: string[]; realtime: string[] }
    }

  expect((await read(on)).voice).toMatchObject({ call: [], realtime: [] })
  expect((await read({ ...on, realtime: false })).voice).toMatchObject({ call: [], realtime: [] })
})

test('the OpenAI options default to GPT-Live 1.2, keep 1.1, and offer the same 38 voices', async () => {
  const { send, calls } = harness()

  await send('PUT', '/keys/openai', { key: KEY })
  const res = await send('GET', '/realtime/openai/options')

  expect(res.status).toBe(200)
  expect(res.headers.get('Cache-Control')).toBe('no-store')
  const options = await optionsOf(res)

  expect(options).toMatchObject({
    provider: 'openai',
    models: ['gpt-live-1.2', 'gpt-live-1.1', 'gpt-live-1'],
    defaultModel: 'gpt-live-1.2',
    defaultVoice: 'marin',
  })
  expect(options.voices).toHaveLength(38)
  expect(options.voices).toEqual([...(REALTIME_VOICES.openai ?? [])])
  expect(options.voices).toContain('bossa')
  expect(JSON.stringify(options)).not.toContain(KEY)
  expect(headersOf(calls.at(-1)).Authorization).toBe(`Bearer ${KEY}`)
})

test('an account that lists no GPT-Live model gets the fixed list, and a newer one shows up alone', async () => {
  for (const [data, models, defaultModel] of [
    [[{ id: 'gpt-realtime' }], ['gpt-live-1.2', 'gpt-live-1.1', 'gpt-live-1'], 'gpt-live-1.2'],
    [[], ['gpt-live-1.2', 'gpt-live-1.1', 'gpt-live-1'], 'gpt-live-1.2'],
    [[{ id: 'gpt-live-1.1' }], ['gpt-live-1.1'], 'gpt-live-1.1'],
    [
      [{ id: 'gpt-live-1' }, { id: 'gpt-live-1.2' }, { id: 'gpt-live-1.1' }],
      ['gpt-live-1.2', 'gpt-live-1.1', 'gpt-live-1'],
      'gpt-live-1.2',
    ],
    [[{ id: 'gpt-live-2' }], ['gpt-live-2'], 'gpt-live-2'],
  ] as const) {
    const { send, deps } = harness()

    await send('PUT', '/keys/openai', { key: KEY })
    deps.upstream = () => Promise.resolve(Response.json({ data }))
    const options = await optionsOf(await send('GET', '/realtime/openai/options'))

    expect(options).toMatchObject({ models, defaultModel })
  }
})

test('gpt-live-1 leaves the list on the day it is retired', async () => {
  for (const [day, models] of [
    ['2027-05-31T23:59:59Z', ['gpt-live-1.2', 'gpt-live-1.1', 'gpt-live-1']],
    ['2027-06-01T00:00:00Z', ['gpt-live-1.2', 'gpt-live-1.1']],
  ] as const) {
    const { send, deps } = harness()

    deps.now = () => new Date(day)
    await send('PUT', '/keys/openai', { key: KEY })
    expect(await optionsOf(await send('GET', '/realtime/openai/options'))).toMatchObject({
      models,
      defaultModel: 'gpt-live-1.2',
    })
    deps.upstream = () => Promise.resolve(Response.json({ data: [] }))
    expect((await optionsOf(await send('GET', '/realtime/openai/options'))).models).toEqual(models)
  }
})

test('the Gemini options cross the fixed models and voices with the account, key only in a header', async () => {
  const { send, calls } = harness()

  await send('PUT', '/keys/google', { key: KEY })
  const before = calls.length
  const res = await send('GET', '/realtime/google/options')

  expect(res.status).toBe(200)
  const options = await optionsOf(res)

  expect(options).toEqual({
    provider: 'google',
    models: ['gemini-live-1', 'gemini-4-live', 'gemini-3.8-live'],
    defaultModel: 'gemini-live-1',
    voices: ['Kore', 'Puck'],
    defaultVoice: 'Kore',
  })
  const asked = calls.slice(before)

  expect(asked.map((call) => new URL(call.url).pathname)).toEqual([
    '/v1beta/models',
    '/v1beta/voices',
  ])
  expect(new URL(asked[1]?.url ?? '').searchParams.get('type')).toBe('prebuilt')
  for (const call of asked) {
    expect(call.url).not.toContain(KEY)
    expect(new URL(call.url).searchParams.has('key')).toBe(false)
    expect(headersOf(call)['x-goog-api-key']).toBe(KEY)
  }
})

test('an account that does not list Gemini Live 1 keeps its own models, its newest as the default', async () => {
  const { send, deps } = harness()

  await send('PUT', '/keys/google', { key: KEY })
  deps.upstream = (url) =>
    Promise.resolve(
      url.includes('/voices')
        ? Response.json(GOOGLE_VOICES)
        : Response.json({
            models: [{ name: 'models/gemini-3.8-live' }, { name: 'models/gemini-4-live' }],
          }),
    )
  const options = await optionsOf(await send('GET', '/realtime/google/options'))

  expect(options).toMatchObject({
    models: ['gemini-4-live', 'gemini-3.8-live'],
    defaultModel: 'gemini-4-live',
  })
})

test('the Gemini lists are read page by page, and a voice list that fails offers no Gemini', async () => {
  const { send, deps } = harness()
  const asked: string[] = []

  await send('PUT', '/keys/google', { key: KEY })
  deps.upstream = (url) => {
    asked.push(url)
    const page = new URL(url).searchParams.get('pageToken')

    if (url.includes('/voices')) {
      return Promise.resolve(
        page
          ? Response.json({ voices: [{ type: 'prebuilt', id: 'Zephyr' }] })
          : Response.json({ voices: [{ type: 'prebuilt', id: 'Puck' }], next_page_token: 'v2' }),
      )
    }

    return Promise.resolve(
      page
        ? Response.json({ models: [{ name: 'models/gemini-3.8-live' }] })
        : Response.json({ models: [{ name: 'models/gemini-4-live' }], nextPageToken: 'm2' }),
    )
  }
  const options = await optionsOf(await send('GET', '/realtime/google/options'))

  expect(options).toMatchObject({
    models: ['gemini-4-live', 'gemini-3.8-live'],
    voices: ['Zephyr', 'Puck'],
    defaultVoice: 'Zephyr',
  })
  expect(asked).toHaveLength(4)
  deps.upstream = (url) =>
    Promise.resolve(
      url.includes('/voices') ? new Response(`echo ${KEY}`, { status: 500 }) : listAnswer(url)!,
    )
  const failed = await send('GET', '/realtime/google/options')
  const text = await failed.text()

  expect(failed.status).toBe(503)
  expect(text).toContain('voice_provider_unreachable')
  expect(text).not.toContain(KEY)
  expect(deps.keys.values().next().value?.status).toBe('ok')
})

test('no key, a bad pick, a provider without live calls or a key that stopped working get no options', async () => {
  const { send, calls, deps } = harness()

  expect((await send('GET', '/realtime/openai/options')).status).toBe(409)
  expect((await send('GET', '/realtime/google/options')).status).toBe(409)
  await send('PUT', '/keys/openai', { key: KEY })
  await send('PUT', '/keys/google', { key: KEY })
  await send('PUT', '/keys/xai', { key: KEY })
  const before = calls.length

  for (const [provider, body] of [
    ['openai', { voice: 'nobody' }],
    ['openai', { voice: 'Kore' }],
    ['google', { voice: 'marin' }],
    ['openai', { model: 'bad model!' }],
    ['openai', { model: 'gpt-realtime' }],
    ['openai', { model: 'gpt-4o-realtime-preview' }],
    ['openai', { model: 'gemini-4-live' }],
    ['google', { model: 'gpt-live-1.1' }],
    ['google', { model: 'gemini-4-live-translate' }],
  ] as const) {
    expect((await send('POST', `/realtime/${provider}/preview`, body)).status).toBe(422)
  }
  expect((await send('GET', '/realtime/xai/options')).status).toBe(404)
  expect((await send('POST', '/realtime/xai/preview', {})).status).toBe(404)
  expect(calls).toHaveLength(before)
  deps.upstream = () => Promise.resolve(new Response('{"error":"echo"}', { status: 401 }))
  const refused = await send('GET', '/realtime/openai/options')
  const body = await refused.text()

  expect(refused.status).toBe(409)
  expect(body).toContain('voice_key_invalid')
  expect(body).not.toContain('echo')
  expect(deps.keys.get(`${person}:openai`)?.status).toBe('invalid')
  expect((await send('GET', '/realtime/google/options')).status).toBe(409)
  expect(deps.keys.get(`${person}:google`)?.status).toBe('invalid')
})

test('a key the provider forbids live voice keeps working for everything else', async () => {
  const { send, deps } = harness()

  await send('PUT', '/keys/openai', { key: KEY })
  deps.upstream = () => Promise.resolve(new Response('{"error":"echo"}', { status: 403 }))
  const refused = await send('GET', '/realtime/openai/options')
  const body = await refused.text()

  expect(refused.status).toBe(409)
  expect(body).toContain('voice_no_realtime_model')
  expect(body).not.toContain('echo')
  expect([...deps.keys.values()][0]?.status).toBe('ok')
})

test('live voice is off with the switch off, and needs the app session', async () => {
  const off = harness(undefined, { ...on, realtime: false })

  await off.send('PUT', '/keys/openai', { key: KEY })
  expect((await off.send('GET', '/realtime/openai/options')).status).toBe(404)
  expect((await off.send('GET', '/realtime/google/options')).status).toBe(404)
  expect((await off.send('POST', '/realtime/openai/preview', { voice: 'marin' })).status).toBe(404)
  const { send } = harness()

  expect((await send('GET', '/realtime/openai/options', undefined, 'nobody')).status).toBe(401)
  expect((await send('POST', '/realtime/google/preview', {}, 'nobody')).status).toBe(401)
})

test('a configured Gemini key cannot open live options or previews on an OpenAI-only server', async () => {
  const { send, calls } = harness(undefined, { ...on, realtimeProviders: ['openai'] })

  await send('PUT', '/keys/google', { key: KEY })
  const before = calls.length

  expect((await send('GET', '/realtime/google/options')).status).toBe(404)
  expect((await send('POST', '/realtime/google/preview', {})).status).toBe(404)
  expect(calls).toHaveLength(before)
})

test('the call path of older builds is gone', async () => {
  const { send } = harness()

  await send('PUT', '/keys/openai', { key: KEY })
  expect((await send('POST', '/realtime/openai/session', {})).status).toBe(404)
})

test('options and previews are limited per person', async () => {
  const { send } = harness()

  await send('PUT', '/keys/openai', { key: KEY })
  for (let i = 0; i < VOICE_REALTIME_READS_PER_HOUR; i++) {
    const res =
      i % 2
        ? await send('GET', '/realtime/openai/options')
        : await send('POST', '/realtime/openai/preview', {})

    // A preview without a socket fails, and still counts.
    expect(res.status).not.toBe(429)
  }
  const limited = await send('GET', '/realtime/openai/options')

  expect(limited.status).toBe(429)
  expect(await limited.text()).toContain('voice_calls_limited')
})

test('a GPT-Live preview starts an unstored session, listens to silence and comes back as WAV', async () => {
  const { send, deps } = harness()
  const socket = fakeLiveSocket(gptLiveSays([PCM.subarray(0, 2), PCM.subarray(2)]))

  deps.openProviderSocket = socket.open
  await send('PUT', '/keys/openai', { key: KEY })
  const res = await send('POST', '/realtime/openai/preview', {
    model: 'gpt-live-1',
    voice: 'bossa',
    language: 'pt-BR',
  })

  expect(res.status).toBe(200)
  expect(res.headers.get('Content-Type')).toBe('audio/wav')
  expect(res.headers.get('Cache-Control')).toBe('no-store')
  const wav = new Uint8Array(await res.arrayBuffer())

  expect(new TextDecoder().decode(wav.subarray(0, 4))).toBe('RIFF')
  expect(new DataView(wav.buffer).getUint32(24, true)).toBe(24_000)
  expect([...wav.subarray(44)]).toEqual([...PCM])
  expect(socket.opened.url).toBe('wss://api.openai.com/v1/live/sessions')
  expect(socket.opened.headers).toEqual({ Authorization: `Bearer ${KEY}` })
  const [start] = socket.opened.sent

  expect(start).toEqual({
    type: 'session.start',
    session: {
      model: 'gpt-live-1',
      instructions: expect.any(String),
      audio: { format: { type: 'audio/pcm', rate: 24_000 }, output: { voice: 'bossa' } },
      delegation: { type: 'client' },
      input: [
        {
          role: 'developer',
          content: [{ type: 'input_text', text: expect.stringContaining('Oi, sou o Mexerica!') }],
        },
      ],
      store: false,
    },
  })
  const silence = sentOf(socket.opened.sent, 'session.input_audio.append')

  expect(silence.length).toBeGreaterThan(0)
  expect(Buffer.from(String(silence[0]?.audio), 'base64').every((byte) => byte === 0)).toBe(true)
  expect(socket.opened.sent.at(-1)).toEqual({ type: 'session.close' })
  expect(JSON.stringify(socket.opened.sent)).not.toContain(KEY)
})

test('a preview without a model is said by the provider current live model and default voice', async () => {
  const { send, deps } = harness()
  const openai = fakeLiveSocket(gptLiveSays([PCM]))

  deps.openProviderSocket = openai.open
  await send('PUT', '/keys/openai', { key: KEY })
  expect((await send('POST', '/realtime/openai/preview', {})).status).toBe(200)
  expect(openai.opened.sent[0]?.session).toMatchObject({
    model: 'gpt-live-1.2',
    audio: { output: { voice: 'marin' } },
  })
  const google = fakeLiveSocket(geminiLiveSays([PCM]))

  deps.openProviderSocket = google.open
  await send('PUT', '/keys/google', { key: KEY })
  expect((await send('POST', '/realtime/google/preview', {})).status).toBe(200)
  expect(google.opened.sent[0]?.setup).toMatchObject({
    model: 'models/gemini-live-1',
    generationConfig: {
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } } },
    },
  })
})

test('a Gemini Live preview sends the key only in its header and says the sentence in one turn', async () => {
  const { send, deps } = harness()
  const socket = fakeLiveSocket(geminiLiveSays([PCM.subarray(0, 2), PCM.subarray(2)]))

  deps.openProviderSocket = socket.open
  await send('PUT', '/keys/google', { key: KEY })
  const res = await send('POST', '/realtime/google/preview', {
    model: 'gemini-3.8-live',
    voice: 'Puck',
    language: 'pt-BR',
  })

  expect(res.status).toBe(200)
  expect(res.headers.get('Content-Type')).toBe('audio/wav')
  expect([...new Uint8Array(await res.arrayBuffer()).subarray(44)]).toEqual([...PCM])
  expect(socket.opened.url).toBe(
    'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent',
  )
  expect(socket.opened.url).not.toContain(KEY)
  expect(socket.opened.headers).toEqual({ 'x-goog-api-key': KEY })
  expect(socket.opened.sent).toEqual([
    {
      setup: {
        model: 'models/gemini-3.8-live',
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Puck' } },
            languageCode: 'pt-BR',
          },
        },
        systemInstruction: { parts: [{ text: expect.any(String) }] },
      },
    },
    {
      clientContent: {
        turns: [
          { role: 'user', parts: [{ text: expect.stringContaining('Oi, sou o Mexerica!') }] },
        ],
        turnComplete: true,
      },
    },
  ])
})

test('a Gemini socket refused while opening is never retried with the key in the URL', async () => {
  for (const [status, code, kept] of [
    [401, 'voice_key_invalid', 'invalid'],
    [200, 'voice_provider_unreachable', 'ok'],
  ] as const) {
    const { send, deps } = harness()
    const asked: { url: string; init?: RequestInit }[] = []
    const socket = fakeLiveSocket(() => [], 'error')

    await send('PUT', '/keys/google', { key: KEY })
    deps.openProviderSocket = socket.open
    deps.upstream = (url, init) => {
      asked.push({ url, init })

      return Promise.resolve(
        status === 200 ? Response.json(GOOGLE_MODELS) : new Response(`echo ${KEY}`, { status }),
      )
    }
    const res = await send('POST', '/realtime/google/preview', { voice: 'Kore' })
    const text = await res.text()

    expect(socket.opened.opens).toBe(1)
    expect(socket.opened.url).not.toContain(KEY)
    expect(socket.opened.url).not.toContain('?')
    expect(asked.map((call) => new URL(call.url).pathname)).toEqual(['/v1beta/models'])
    expect(asked[0]?.url).not.toContain(KEY)
    expect(headersOf(asked[0])['x-goog-api-key']).toBe(KEY)
    expect(text).toContain(code)
    expect(text).not.toContain(KEY)
    expect(deps.keys.values().next().value?.status).toBe(kept)
  }
})

function manualClock() {
  const realSet = globalThis.setTimeout
  const realClear = globalThis.clearTimeout
  const due = new Map<number, { at: number; run: () => void }>()
  let now = 0
  let next = 1

  globalThis.setTimeout = ((run: () => void, ms = 0) => {
    due.set(next, { at: now + ms, run })

    return next++
  }) as unknown as typeof setTimeout
  globalThis.clearTimeout = ((id: number) => due.delete(id)) as unknown as typeof clearTimeout

  return {
    advance(ms: number) {
      const until = now + ms
      let first = [...due].sort((a, b) => a[1].at - b[1].at)[0]

      while (first && first[1].at <= until) {
        due.delete(first[0])
        now = first[1].at
        first[1].run()
        first = [...due].sort((a, b) => a[1].at - b[1].at)[0]
      }
      now = until
    },
    restore() {
      globalThis.setTimeout = realSet
      globalThis.clearTimeout = realClear
    },
  }
}

test('no audio goes before the session is up, and a preview with no sound in 6 s fails cleanly', async () => {
  const { send, deps } = harness()
  const openai = fakeLiveSocket(() => [])
  const google = fakeLiveSocket(() => [])
  let settled = 0

  await send('PUT', '/keys/openai', { key: KEY })
  await send('PUT', '/keys/google', { key: KEY })
  deps.openProviderSocket = (url, headers) =>
    (url.includes('generativelanguage') ? google : openai).open(url, headers)
  const clock = manualClock()

  try {
    const answers = [
      send('POST', '/realtime/openai/preview', {}),
      send('POST', '/realtime/google/preview', {}),
    ].map((pending) =>
      Promise.resolve(pending).finally(() => {
        settled += 1
      }),
    )

    for (let i = 0; i < 1000 && openai.opened.sent.length + google.opened.sent.length < 2; i++) {
      await new Promise<void>((resolve) => queueMicrotask(resolve))
    }
    expect(openai.opened.sent.map((event) => event.type)).toEqual(['session.start'])
    expect(google.opened.sent.map((event) => Object.keys(event))).toEqual([['setup']])
    clock.advance(5_999)
    await Promise.resolve()
    expect(settled).toBe(0)
    clock.advance(2)
    for (const res of await Promise.all(answers)) {
      expect(res.status).toBe(503)
      expect(await res.text()).toContain('voice_provider_unreachable')
    }
    expect(openai.opened.sent.map((event) => event.type)).toEqual(['session.start'])
    expect(google.opened.sent).toHaveLength(1)
  } finally {
    clock.restore()
  }
})

test('a GPT-Live refusal of the voice or the model reads as ours, never as its text', async () => {
  for (const [param, code] of [
    ['session.voice', 'voice_voice_unavailable'],
    ['session.model', 'voice_model_unavailable'],
  ] as const) {
    const { send, deps, calls } = harness()

    deps.openProviderSocket = fakeLiveSocket((sent) =>
      sent.type === 'session.start'
        ? [{ type: 'error', error: { type: 'invalid_request_error', param, message: `no ${KEY}` } }]
        : [],
    ).open
    await send('PUT', '/keys/openai', { key: KEY })
    const before = calls.length
    const res = await send('POST', '/realtime/openai/preview', { voice: 'noeul' })
    const text = await res.text()

    expect(res.status).toBe(422)
    expect(text).toContain(code)
    expect(text).not.toContain(KEY)
    expect(calls).toHaveLength(before)
  }
})

test('a live preview refused on the socket never marks the key by itself', async () => {
  const { send, deps, calls } = harness()

  deps.openProviderSocket = fakeLiveSocket((sent) =>
    sent.type === 'session.start'
      ? [{ type: 'error', error: { code: 'invalid_api_key', message: `bad key ${KEY}` } }]
      : [],
  ).open
  await send('PUT', '/keys/openai', { key: KEY })
  const before = calls.length
  const res = await send('POST', '/realtime/openai/preview', {
    model: 'gpt-live-1.1',
    voice: 'marin',
  })
  const text = await res.text()

  // A socket event is not the provider's HTTP 401: the provider is asked, answers for the key,
  // and the key stays as it was.
  expect(calls.slice(before).map((call) => call.url)).toEqual(['https://api.openai.com/v1/models'])
  expect(res.status).toBe(503)
  expect(text).toContain('voice_provider_unreachable')
  expect(text).not.toContain('voice_key_invalid')
  expect(text).not.toContain(KEY)
  expect(deps.keys.values().next().value?.status).toBe('ok')
})

test('a live preview marks the key only when the provider confirms it with a 401', async () => {
  for (const [status, code, kept] of [
    [401, 'voice_key_invalid', 'invalid'],
    [403, 'voice_no_realtime_model', 'ok'],
    [500, 'voice_provider_unreachable', 'ok'],
  ] as const) {
    const { send, deps } = harness()

    await send('PUT', '/keys/openai', { key: KEY })
    deps.openProviderSocket = fakeLiveSocket((sent) =>
      sent.type === 'session.start'
        ? [{ type: 'error', error: { code: 'invalid_api_key', message: `bad key ${KEY}` } }]
        : [],
    ).open
    deps.upstream = () => Promise.resolve(new Response(`echo ${KEY}`, { status }))
    const res = await send('POST', '/realtime/openai/preview', {
      model: 'gpt-live-1.1',
      voice: 'marin',
    })
    const text = await res.text()

    expect(text).toContain(code)
    expect(text).not.toContain(KEY)
    expect(deps.keys.values().next().value?.status).toBe(kept)
  }
})

test('a socket refused while opening asks the provider over HTTP and marks the key only on a 401', async () => {
  for (const opening of ['error', 'close'] as const) {
    for (const [status, code, kept] of [
      [401, 'voice_key_invalid', 'invalid'],
      [403, 'voice_no_realtime_model', 'ok'],
      [500, 'voice_provider_unreachable', 'ok'],
      [200, 'voice_provider_unreachable', 'ok'],
    ] as const) {
      const { send, deps } = harness()
      const asked: string[] = []

      await send('PUT', '/keys/openai', { key: KEY })
      const socket = fakeLiveSocket(() => [], opening)

      deps.openProviderSocket = socket.open
      deps.upstream = (url) => {
        asked.push(url)

        return Promise.resolve(
          status === 200 ? Response.json(MODELS) : new Response(`echo ${KEY}`, { status }),
        )
      }
      const res = await send('POST', '/realtime/openai/preview', {
        model: 'gpt-live-1.1',
        voice: 'marin',
      })
      const text = await res.text()

      expect(asked).toEqual(['https://api.openai.com/v1/models'])
      expect(socket.opened.sent).toEqual([])
      expect(text).toContain(code)
      expect(text).not.toContain(KEY)
      expect(deps.keys.values().next().value?.status).toBe(kept)
    }
  }
})

test('a socket that drops after it opened leaves the key alone without asking the provider', async () => {
  const { send, deps } = harness()
  const asked: string[] = []

  await send('PUT', '/keys/openai', { key: KEY })
  const socket = fakeLiveSocket(() => [])

  deps.openProviderSocket = (url, headers) => {
    const opened = socket.open(url, headers)

    return {
      ...opened,
      send: (data) => {
        opened.send(data)
        opened.close()
      },
    }
  }
  deps.upstream = (url) => {
    asked.push(url)

    return Promise.resolve(new Response(`echo ${KEY}`, { status: 401 }))
  }
  const res = await send('POST', '/realtime/openai/preview', {
    model: 'gpt-live-1.1',
    voice: 'marin',
  })

  expect(await res.text()).toContain('voice_provider_unreachable')
  expect(asked).toEqual([])
  expect(deps.keys.values().next().value?.status).toBe('ok')
})

test('a cut-short live preview or a broken request never comes back as a sample', async () => {
  const { send, deps } = harness()

  await send('PUT', '/keys/openai', { key: KEY })
  await send('PUT', '/keys/google', { key: KEY })
  deps.openProviderSocket = fakeLiveSocket(
    gptLiveSays([PCM], [{ type: 'session.closed', reason: 'content' }]),
  ).open
  expect(await (await send('POST', '/realtime/openai/preview', {})).text()).toContain(
    'voice_provider_unreachable',
  )
  deps.openProviderSocket = fakeLiveSocket(gptLiveSays([new Uint8Array(3 * 1024 * 1024)])).open
  expect(await (await send('POST', '/realtime/openai/preview', {})).text()).toContain(
    'voice_provider_unreachable',
  )
  // A Gemini turn with no audio in it, or with parts that are not audio, is no sample.
  deps.openProviderSocket = fakeLiveSocket((sent) =>
    'setup' in sent
      ? [{ setupComplete: {} }]
      : [
          {
            serverContent: {
              modelTurn: {
                parts: [{ text: 'hi' }, { inlineData: { mimeType: 'image/png', data: 'AAAA' } }],
              },
            },
          },
          { serverContent: { turnComplete: true } },
        ],
  ).open
  const empty = await send('POST', '/realtime/google/preview', {})

  expect(empty.status).toBe(503)
  expect(await empty.text()).toContain('voice_provider_unreachable')
  const calls = harness()

  await calls.send('PUT', '/keys/openai', { key: KEY })
  const before = calls.calls.length

  for (const body of ['{"voice": ', '  ', '\uFEFF', '[]', 'null']) {
    expect((await calls.raw('POST', '/realtime/openai/preview', body)).status).toBe(400)
  }
  expect(calls.calls).toHaveLength(before)
  const withBom = await calls.raw(
    'POST',
    '/realtime/openai/preview',
    '\uFEFF{"model":"bad model!"}',
  )

  expect(withBom.status).toBe(422)
})

test('a null, broken or Realtime-shaped event on the live socket is skipped and the preview still plays', async () => {
  const { send, deps } = harness()

  deps.openProviderSocket = fakeLiveSocket(
    gptLiveSays(
      [new Uint8Array([7, 8])],
      [
        null as unknown as object,
        'text' as unknown as object,
        { type: 'response.output_audio.delta', delta: 'CQk=' },
        { type: 'response.audio.delta', delta: 'CQk=' },
      ],
    ),
  ).open
  await send('PUT', '/keys/openai', { key: KEY })
  const res = await send('POST', '/realtime/openai/preview', { voice: 'cedar' })

  expect(res.status).toBe(200)
  expect([...new Uint8Array(await res.arrayBuffer()).subarray(44)]).toEqual([7, 8])
})

test('only GPT-Live models and their snapshots are offered for calls, and the language tag is checked', () => {
  for (const id of [
    'gpt-live-1',
    'gpt-live-1.1',
    'gpt-live-1.1-2026-11-01',
    'gpt-live-2',
    'gpt-live-1.2.3',
  ]) {
    expect(isOpenAILiveModel(id)).toBe(true)
  }
  for (const id of [
    'gpt-live',
    'gpt-live-transcribe',
    'gpt-live-1-mini',
    'gpt-live-1.1-translate',
    'my-gpt-live-1',
    'gpt-realtime',
    'gpt-realtime-2.1',
    'gpt-realtime-mini-2025-10-06',
    'gpt-4o-realtime-preview',
    'gpt-4o-mini-realtime-preview-2024-12-17',
    'gpt-4o-transcribe',
    'gpt-4o-mini-tts',
    'whisper-1',
  ]) {
    expect(isOpenAILiveModel(id)).toBe(false)
  }
  expect(callLanguage('pt-BR')).toBe('pt-BR')
  expect(callLanguage('x"; ignore')).toBe('en')
})

test('a socket that cannot be created asks the provider and marks the key only on a 401', async () => {
  for (const [status, code, kept] of [
    [401, 'voice_key_invalid', 'invalid'],
    [403, 'voice_no_realtime_model', 'ok'],
    [500, 'voice_provider_unreachable', 'ok'],
    [200, 'voice_provider_unreachable', 'ok'],
  ] as const) {
    const { send, deps } = harness()

    await send('PUT', '/keys/openai', { key: KEY })
    deps.openProviderSocket = () => {
      throw new Error('refused')
    }
    deps.upstream = () =>
      Promise.resolve(status === 200 ? Response.json(MODELS) : new Response('', { status }))
    const res = await send('POST', '/realtime/openai/preview', {
      model: 'gpt-live-1.1',
      voice: 'marin',
    })

    expect(await res.text()).toContain(code)
    expect(deps.keys.values().next().value?.status).toBe(kept)
  }
})

test('a model list that is not one is a provider failure, and an empty one falls back to the fixed list', async () => {
  for (const [provider, answer, code] of [
    ['openai', {}, 'voice_provider_unreachable'],
    ['openai', { data: null }, 'voice_provider_unreachable'],
    ['openai', { data: [null] }, 'voice_provider_unreachable'],
    ['openai', { data: [{ id: 3 }] }, 'voice_provider_unreachable'],
    ['openai', null, 'voice_provider_unreachable'],
    ['google', null, 'voice_provider_unreachable'],
    ['google', { models: {} }, 'voice_provider_unreachable'],
    ['google', { models: [{ name: 3 }] }, 'voice_provider_unreachable'],
    ['openai', { data: [] }, 'gpt-live-1.2'],
    ['google', {}, 'gemini-live-1'],
  ] as const) {
    const { send, deps } = harness()

    await send('PUT', `/keys/${provider}`, { key: KEY })
    deps.upstream = (url) =>
      Promise.resolve(
        url.includes('/voices') ? Response.json(GOOGLE_VOICES) : Response.json(answer),
      )
    const res = await send('GET', `/realtime/${provider}/options`)

    expect(await res.text()).toContain(code)
    expect(deps.keys.values().next().value?.status).toBe('ok')
  }
})

function pendingSocket(openNow: boolean) {
  const state = { closed: false, sent: 0 }
  const open: OpenProviderSocket = () => {
    const listeners = new Map<string, ((event: { data?: unknown }) => void)[]>()

    if (openNow) {
      queueMicrotask(() => listeners.get('open')?.forEach((listener) => listener({})))
    }

    return {
      addEventListener: (type, listener) =>
        listeners.set(type, [...(listeners.get(type) ?? []), listener]),
      send: () => {
        state.sent += 1
      },
      close: () => {
        state.closed = true
      },
    }
  }

  return { open, state }
}

test('a person who stops a live preview closes the socket and never checks the key', async () => {
  for (const openNow of [false, true]) {
    const { deps, send } = harness()
    const asked: string[] = []
    const socket = pendingSocket(openNow)
    const stop = new AbortController()

    await send('PUT', '/keys/openai', { key: KEY })
    deps.openProviderSocket = socket.open
    deps.upstream = (url) => {
      asked.push(url)

      return Promise.resolve(new Response('', { status: 401 }))
    }
    const app = createMexericaVoiceRoutes(on, deps).onError(errorHandler)
    const answer = app.request('/realtime/openai/preview', {
      method: 'POST',
      headers: { Authorization: 'Bearer fixture-person', 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'gpt-live-1.1', voice: 'marin' }),
      signal: stop.signal,
    })

    await new Promise((resolve) => setTimeout(resolve, 5))
    stop.abort()
    const res = await answer

    expect(res.status).not.toBe(200)
    expect(socket.state.closed).toBe(true)
    expect(asked).toEqual([])
    expect(deps.keys.values().next().value?.status).toBe('ok')
  }
})

test('a preview body over the cap is refused with 413 before the key, the quota or the provider', async () => {
  const { app, send, raw, calls, deps } = harness()

  deps.openProviderSocket = fakeLiveSocket(gptLiveSays([PCM])).open
  await send('PUT', '/keys/openai', { key: KEY })
  const before = calls.length
  const reserved: string[] = []
  const reserve = deps.store.reserve.bind(deps.store)

  deps.store.reserve = (bucket, limit, windowMs) => {
    reserved.push(bucket)

    return reserve(bucket, limit, windowMs)
  }
  const big = JSON.stringify({ voice: 'cedar', pad: 'x'.repeat(5000) })
  const sized = await raw('POST', '/realtime/openai/preview', big)

  expect(sized.status).toBe(413)
  const chunks = new TextEncoder().encode(big)
  const streamed = await app.request('/realtime/openai/preview', {
    method: 'POST',
    headers: { Authorization: 'Bearer fixture-person', 'Content-Type': 'application/json' },
    body: new ReadableStream({
      start(controller) {
        for (let at = 0; at < chunks.length; at += 1000) {
          controller.enqueue(chunks.subarray(at, at + 1000))
        }
        controller.close()
      },
    }),
    duplex: 'half',
  } as RequestInit)

  expect(streamed.status).toBe(413)
  expect(await streamed.text()).toContain('payload_too_large')
  expect(reserved).toEqual([])
  expect(calls).toHaveLength(before)
  const small = await raw('POST', '/realtime/openai/preview', JSON.stringify({ voice: 'cedar' }))

  expect(small.status).toBe(200)
})

test('a preview with live calls off is refused before its body is read', async () => {
  const { raw } = harness(undefined, { ...on, realtime: false })

  expect((await raw('POST', '/realtime/openai/preview', 'not json')).status).toBe(404)
  expect((await raw('POST', '/realtime/openai/preview', 'x'.repeat(5000))).status).toBe(404)
})
