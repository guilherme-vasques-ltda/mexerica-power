import { expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'

import { wavOf } from './live-preview'
import { callLanguage } from './preview-sentence'
import { isOpenAIRealtimeModel } from './realtime'
import { VOICE_REALTIME_READS_PER_HOUR } from './realtime-routes'
import { createMexericaVoiceRoutes } from './routes'
import { memoryDeps } from './test-doubles'

import type { OpenProviderSocket } from './provider-socket'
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
  tts: false,
  stt: false,
  maxCallSeconds: 1800,
  silenceSeconds: 60,
}
const KEY = 'fixture-key-0123456789abcdefghij'
const MODELS = {
  data: [
    { id: 'gpt-realtime', created: 100 },
    { id: 'gpt-realtime-2.1', created: 300 },
    { id: 'gpt-realtime-mini', created: 200 },
    { id: 'gpt-4o-transcribe', created: 400 },
    { id: 'gpt-5', created: 500 },
  ],
}

const bodyOf = (call?: { init?: RequestInit }) =>
  typeof call?.init?.body === 'string' ? call.init.body : ''

function harness(
  answer: (url: string, init?: RequestInit) => Response = () =>
    new Response(new Uint8Array([0xff, 0xfb, 1]), {
      headers: { 'Content-Type': 'audio/mpeg' },
    }),
  settings = on,
) {
  const calls: { url: string; init?: RequestInit }[] = []
  const deps = memoryDeps({
    upstream: (input, init) => {
      calls.push({ url: input, init })

      return Promise.resolve(
        input.endsWith('/v1/models') ? Response.json(MODELS) : answer(input, init),
      )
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

test('the offer never lists live calls, with the live switch on or off', async () => {
  const read = async (settings: MexericaVoiceSettings) =>
    (await (await harness(undefined, settings).send('GET', '/capabilities')).json()) as {
      voice: { call: string[]; realtime: string[] }
    }

  expect((await read(on)).voice).toMatchObject({ call: [], realtime: [] })
  expect((await read({ ...on, realtime: false })).voice).toMatchObject({ call: [], realtime: [] })
})

test('the options list the account live models newest first and the voices', async () => {
  const { send, calls } = harness()

  await send('PUT', '/keys/openai', { key: KEY })
  const res = await send('GET', '/realtime/openai/options')

  expect(res.status).toBe(200)
  expect(res.headers.get('Cache-Control')).toBe('no-store')
  const { options } = (await res.json()) as { options: Record<string, unknown> }

  expect(options).toMatchObject({
    provider: 'openai',
    models: ['gpt-realtime-2.1', 'gpt-realtime-mini', 'gpt-realtime'],
    defaultModel: 'gpt-realtime-2.1',
    defaultVoice: 'marin',
  })
  expect(JSON.stringify(options)).not.toContain(KEY)
  expect((calls.at(-1)?.init?.headers as Record<string, string>).Authorization).toBe(
    `Bearer ${KEY}`,
  )
})

test('no key, a bad pick, a provider that is off or a key that stopped working get no options', async () => {
  const { send, calls, deps } = harness()

  expect((await send('GET', '/realtime/openai/options')).status).toBe(409)
  await send('PUT', '/keys/openai', { key: KEY })
  const before = calls.length

  expect((await send('POST', '/realtime/openai/preview', { voice: 'nobody' })).status).toBe(422)
  expect((await send('POST', '/realtime/openai/preview', { model: 'bad model!' })).status).toBe(422)
  expect((await send('GET', '/realtime/google/options')).status).toBe(404)
  expect((await send('POST', '/realtime/google/preview', {})).status).toBe(404)
  expect(calls).toHaveLength(before)
  deps.upstream = () => Promise.resolve(new Response('{"error":"echo"}', { status: 401 }))
  const refused = await send('GET', '/realtime/openai/options')
  const body = await refused.text()

  expect(refused.status).toBe(409)
  expect(body).toContain('voice_key_invalid')
  expect(body).not.toContain('echo')
  expect([...deps.keys.values()][0]?.status).toBe('invalid')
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
  expect((await off.send('POST', '/realtime/openai/preview', { voice: 'marin' })).status).toBe(404)
  const { send } = harness()

  expect((await send('GET', '/realtime/openai/options', undefined, 'nobody')).status).toBe(401)
  expect((await send('POST', '/realtime/openai/preview', {}, 'nobody')).status).toBe(401)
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
    const path = i % 2 ? '/realtime/openai/options' : '/realtime/openai/preview'

    expect((await send(i % 2 ? 'GET' : 'POST', path, i % 2 ? undefined : {})).status).toBe(200)
  }
  const limited = await send('GET', '/realtime/openai/options')

  expect(limited.status).toBe(429)
  expect(await limited.text()).toContain('voice_calls_limited')
})

test('a voice preview is spoken with the picked voice and handed straight back', async () => {
  const { send, calls } = harness()

  await send('PUT', '/keys/openai', { key: KEY })
  const res = await send('POST', '/realtime/openai/preview', { voice: 'coral', language: 'pt-BR' })

  expect(res.status).toBe(200)
  expect(res.headers.get('Content-Type')).toBe('audio/mpeg')
  expect(res.headers.get('Cache-Control')).toBe('no-store')
  expect([...new Uint8Array(await res.arrayBuffer())]).toEqual([0xff, 0xfb, 1])
  const body = JSON.parse(bodyOf(calls.at(-1))) as { voice: string; input: string }

  expect(body.voice).toBe('coral')
  expect(body.input).toContain('Olá')
})

function fakeSocket(
  answers: (sent: { type: string }) => object[],
  opening: 'open' | 'error' | 'close' = 'open',
) {
  const opened: { url: string; headers: Record<string, string>; sent: { type: string }[] } = {
    url: '',
    headers: {},
    sent: [],
  }
  const open: OpenProviderSocket = (url, headers) => {
    const listeners = new Map<string, ((event: { data?: unknown }) => void)[]>()
    const emit = (type: string, data?: unknown) =>
      listeners.get(type)?.forEach((listener) => listener({ data }))

    opened.url = url
    opened.headers = headers
    queueMicrotask(() => {
      // A refused upgrade (the provider's HTTP 401 or 403) reaches the server only as error and close.
      if (opening === 'error') emit('error')
      if (opening !== 'open') emit('close')
      else emit('open')
    })

    return {
      addEventListener: (type, listener) =>
        listeners.set(type, [...(listeners.get(type) ?? []), listener]),
      send: (data) => {
        const sent = JSON.parse(data) as { type: string }

        opened.sent.push(sent)
        for (const answer of answers(sent)) emit('message', JSON.stringify(answer))
      },
      close: () => emit('close'),
    }
  }

  return { open, opened }
}

test('a preview with a model is spoken by that live model and comes back as WAV', async () => {
  const { send, deps } = harness()
  const pcm = Buffer.from([1, 2, 3, 4])
  const socket = fakeSocket((sent) =>
    sent.type === 'response.create'
      ? [
          { type: 'response.output_audio.delta', delta: pcm.subarray(0, 2).toString('base64') },
          { type: 'response.output_audio.delta', delta: pcm.subarray(2).toString('base64') },
          { type: 'response.done', response: { status: 'completed' } },
        ]
      : [],
  )

  deps.openProviderSocket = socket.open
  await send('PUT', '/keys/openai', { key: KEY })
  const res = await send('POST', '/realtime/openai/preview', {
    model: 'gpt-realtime-mini',
    voice: 'cedar',
    language: 'pt-BR',
  })

  expect(res.status).toBe(200)
  expect(res.headers.get('Content-Type')).toBe('audio/wav')
  expect(res.headers.get('Cache-Control')).toBe('no-store')
  const wav = new Uint8Array(await res.arrayBuffer())

  expect(new TextDecoder().decode(wav.subarray(0, 4))).toBe('RIFF')
  expect([...wav.subarray(44)]).toEqual([1, 2, 3, 4])
  expect(socket.opened.url).toBe('wss://api.openai.com/v1/realtime?model=gpt-realtime-mini')
  expect(socket.opened.headers.Authorization).toBe(`Bearer ${KEY}`)
  const [session, item] = socket.opened.sent as unknown as [
    { session: { audio: { output: { voice: string } } } },
    { item: { content: { text: string }[] } },
  ]

  expect(session.session.audio.output.voice).toBe('cedar')
  expect(item.item.content[0]?.text).toContain('Olá')
})

test('a live preview refused on the socket never marks the key by itself', async () => {
  const { send, deps, calls } = harness()

  deps.openProviderSocket = fakeSocket((sent) =>
    sent.type === 'response.create'
      ? [{ type: 'error', error: { code: 'invalid_api_key', message: `bad key ${KEY}` } }]
      : [],
  ).open
  await send('PUT', '/keys/openai', { key: KEY })
  const before = calls.length
  const res = await send('POST', '/realtime/openai/preview', {
    model: 'gpt-realtime',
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
  deps.openProviderSocket = fakeSocket(() => []).open
  expect(wavOf(new Uint8Array(0)).byteLength).toBe(44)
  expect(
    (await send('POST', '/realtime/openai/preview', { model: 'bad model!', voice: 'marin' }))
      .status,
  ).toBe(422)
})

test('a live preview marks the key only when the provider confirms it with a 401', async () => {
  for (const [status, code, kept] of [
    [401, 'voice_key_invalid', 'invalid'],
    [403, 'voice_no_realtime_model', 'ok'],
    [500, 'voice_provider_unreachable', 'ok'],
  ] as const) {
    const { send, deps } = harness()

    await send('PUT', '/keys/openai', { key: KEY })
    deps.openProviderSocket = fakeSocket((sent) =>
      sent.type === 'response.create'
        ? [{ type: 'error', error: { code: 'invalid_api_key', message: `bad key ${KEY}` } }]
        : [],
    ).open
    deps.upstream = () => Promise.resolve(new Response(`echo ${KEY}`, { status }))
    const res = await send('POST', '/realtime/openai/preview', {
      model: 'gpt-realtime',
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
      const socket = fakeSocket(() => [], opening)

      deps.openProviderSocket = socket.open
      deps.upstream = (url) => {
        asked.push(url)

        return Promise.resolve(
          status === 200 ? Response.json(MODELS) : new Response(`echo ${KEY}`, { status }),
        )
      }
      const res = await send('POST', '/realtime/openai/preview', {
        model: 'gpt-realtime',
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
  const socket = fakeSocket(() => [])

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
    model: 'gpt-realtime',
    voice: 'marin',
  })

  expect(await res.text()).toContain('voice_provider_unreachable')
  expect(asked).toEqual([])
  expect(deps.keys.values().next().value?.status).toBe('ok')
})

test('a cut-short live preview or a broken request never comes back as a sample', async () => {
  const { send, deps } = harness()
  const delta = Buffer.from([1, 2]).toString('base64')

  deps.openProviderSocket = fakeSocket((sent) =>
    sent.type === 'response.create'
      ? [
          { type: 'response.output_audio.delta', delta },
          { type: 'response.done', response: { status: 'incomplete' } },
        ]
      : [],
  ).open
  await send('PUT', '/keys/openai', { key: KEY })
  const cut = await send('POST', '/realtime/openai/preview', {
    model: 'gpt-realtime',
    voice: 'marin',
  })

  expect(await cut.text()).toContain('voice_provider_unreachable')
  deps.openProviderSocket = fakeSocket((sent) =>
    sent.type === 'response.create'
      ? [{ type: 'response.output_audio.delta', delta: 'A'.repeat(3 * 1024 * 1024) }]
      : [],
  ).open
  const huge = await send('POST', '/realtime/openai/preview', {
    model: 'gpt-realtime',
    voice: 'marin',
  })

  expect(await huge.text()).toContain('voice_provider_unreachable')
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

test('only live models are offered and the language tag is checked', () => {
  expect(isOpenAIRealtimeModel('gpt-realtime-2.1')).toBe(true)
  expect(isOpenAIRealtimeModel('gpt-4o-mini-realtime-preview')).toBe(true)
  expect(isOpenAIRealtimeModel('gpt-4o-transcribe')).toBe(false)
  expect(isOpenAIRealtimeModel('gpt-realtime-transcribe')).toBe(false)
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
      model: 'gpt-realtime',
      voice: 'marin',
    })

    expect(await res.text()).toContain(code)
    expect(deps.keys.values().next().value?.status).toBe(kept)
  }
})

test('a voice sample that is not audio never reaches the person', async () => {
  const sentinel = 'sentinel-provider-text'
  const { send } = harness(() => Response.json({ note: sentinel }))

  await send('PUT', '/keys/openai', { key: KEY })
  const res = await send('POST', '/realtime/openai/preview', { voice: 'coral' })

  const text = await res.text()

  expect(res.status).toBe(503)
  expect(text).toContain('voice_provider_unreachable')
  expect(text).not.toContain(sentinel)
})

test('a null event on the live socket is skipped and the preview still plays', async () => {
  const { send, deps } = harness()
  const socket = fakeSocket((sent) =>
    sent.type === 'response.create'
      ? [
          null as unknown as object,
          { type: 'response.output_audio.delta', delta: Buffer.from([7, 8]).toString('base64') },
          { type: 'response.done', response: { status: 'completed' } },
        ]
      : [],
  )

  deps.openProviderSocket = socket.open
  await send('PUT', '/keys/openai', { key: KEY })
  const res = await send('POST', '/realtime/openai/preview', {
    model: 'gpt-realtime',
    voice: 'cedar',
  })

  expect(res.status).toBe(200)
  expect([...new Uint8Array(await res.arrayBuffer()).subarray(44)]).toEqual([7, 8])
})

test('a live model whose name says whisper is never offered for calls', () => {
  expect(isOpenAIRealtimeModel('gpt-realtime-whisper')).toBe(false)
})

test('a model list that is not one is a provider failure, and a real empty list means no models', async () => {
  for (const [answer, code] of [
    [{}, 'voice_provider_unreachable'],
    [{ data: null }, 'voice_provider_unreachable'],
    [{ data: [null] }, 'voice_provider_unreachable'],
    [{ data: [{ id: 3 }] }, 'voice_provider_unreachable'],
    [null, 'voice_provider_unreachable'],
    [{ data: [] }, 'voice_no_realtime_model'],
  ] as const) {
    const { send, deps } = harness()

    await send('PUT', '/keys/openai', { key: KEY })
    deps.upstream = () => Promise.resolve(Response.json(answer))
    const res = await send('GET', '/realtime/openai/options')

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
      body: JSON.stringify({ model: 'gpt-realtime', voice: 'marin' }),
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

test('a person who stops a speech preview aborts the request to the provider', async () => {
  const stop = new AbortController()
  let seen: AbortSignal | null | undefined
  const { deps, send } = harness()

  await send('PUT', '/keys/openai', { key: KEY })
  deps.upstream = (_url, init) => {
    seen = init?.signal

    return new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
    })
  }
  const app = createMexericaVoiceRoutes(on, deps).onError(errorHandler)
  const answer = app.request('/realtime/openai/preview', {
    method: 'POST',
    headers: { Authorization: 'Bearer fixture-person', 'Content-Type': 'application/json' },
    body: JSON.stringify({ voice: 'marin' }),
    signal: stop.signal,
  })

  await new Promise((resolve) => setTimeout(resolve, 5))
  stop.abort()
  const res = await answer

  expect(res.status).not.toBe(200)
  expect(seen?.aborted).toBe(true)
  expect(deps.keys.values().next().value?.status).toBe('ok')
})

test('only the conversational live families and their snapshots are offered for calls', () => {
  for (const id of [
    'gpt-realtime',
    'gpt-realtime-mini',
    'gpt-realtime-2025-08-28',
    'gpt-realtime-mini-2025-10-06',
    'gpt-realtime-2.1',
    'gpt-4o-realtime-preview',
    'gpt-4o-realtime-preview-2024-12-17',
    'gpt-4o-mini-realtime-preview-2024-12-17',
  ]) {
    expect(isOpenAIRealtimeModel(id)).toBe(true)
  }
  for (const id of [
    'gpt-realtime-translate',
    'gpt-realtime-translate-2025-12-01',
    'gpt-realtime-transcribe',
    'gpt-4o-transcribe',
    'gpt-realtime-whisper',
    'whisper-1',
    'gpt-4o-mini-tts',
    'gpt-realtime-mini-search',
    'my-gpt-realtime',
  ]) {
    expect(isOpenAIRealtimeModel(id)).toBe(false)
  }
})

test('a sample sent as octet-stream plays only when it starts like an MP3', async () => {
  for (const [body, status] of [
    [new Uint8Array([0x49, 0x44, 0x33, 4]), 200],
    [new Uint8Array([0xff, 0xf3, 1]), 200],
    [new TextEncoder().encode('{"error":"x"}'), 503],
    [new TextEncoder().encode('<html></html>'), 503],
    [new Uint8Array([0xff, 0x1f, 1]), 503],
  ] as const) {
    const { send } = harness(
      () => new Response(body, { headers: { 'Content-Type': 'application/octet-stream' } }),
    )

    await send('PUT', '/keys/openai', { key: KEY })
    const res = await send('POST', '/realtime/openai/preview', { voice: 'coral' })

    expect(res.status).toBe(status)
    if (status === 200) {
      expect([...new Uint8Array(await res.arrayBuffer())]).toEqual([...body])
    } else {
      expect(await res.text()).toContain('voice_provider_unreachable')
    }
  }
  const { send } = harness(
    () => new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } }),
  )

  await send('PUT', '/keys/openai', { key: KEY })
  expect((await send('POST', '/realtime/openai/preview', { voice: 'coral' })).status).toBe(503)
})

test('a numbered live mini model and its snapshots are offered, even as the only one', async () => {
  for (const id of ['gpt-realtime-2.1-mini', 'gpt-realtime-2.1-mini-2026-03-01']) {
    expect(isOpenAIRealtimeModel(id)).toBe(true)
  }
  expect(isOpenAIRealtimeModel('gpt-realtime-2.1-translate')).toBe(false)
  const { send, deps } = harness()

  await send('PUT', '/keys/openai', { key: KEY })
  deps.upstream = () =>
    Promise.resolve(Response.json({ data: [{ id: 'gpt-realtime-2.1-mini', created: 1 }] }))
  const res = await send('GET', '/realtime/openai/options')

  expect(res.status).toBe(200)
  const { options } = (await res.json()) as { options: Record<string, unknown> }

  expect(options).toMatchObject({
    models: ['gpt-realtime-2.1-mini'],
    defaultModel: 'gpt-realtime-2.1-mini',
  })
})

test('a preview body over the cap is refused with 413 before the key, the quota or the provider', async () => {
  const { app, send, raw, calls, deps } = harness()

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
