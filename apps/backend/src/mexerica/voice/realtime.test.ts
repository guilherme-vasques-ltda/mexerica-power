import { expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'

import { wavOf } from './live-preview'
import { OPERATOR_TOOL_NAMES, callLanguage, operatorInstructions } from './operator'
import { isOpenAIRealtimeModel, REALTIME_SECRET_SECONDS } from './realtime'
import { VOICE_CALLS_PER_HOUR } from './realtime-routes'
import { createMexericaVoiceRoutes } from './routes'
import { memoryDeps } from './test-doubles'

import type { OpenPreviewSocket } from './live-preview'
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
  answer: (url: string, init?: RequestInit) => Response = (url) =>
    url.endsWith('/client_secrets')
      ? Response.json({ value: 'ek_fixture', expires_at: 1_800_000_000 })
      : new Response(new Uint8Array([0xff, 0xfb, 1]), {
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

  return { calls, deps, send, raw }
}

test('the offer lists live calls with OpenAI only while the live switch is on', async () => {
  const read = async (settings: MexericaVoiceSettings) =>
    (await (await harness(undefined, settings).send('GET', '/capabilities')).json()) as {
      voice: { call: string[]; realtime: string[] }
    }

  expect((await read(on)).voice).toMatchObject({ call: ['realtime'], realtime: ['openai'] })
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

test('a call credential is made from the sealed key with the operator locked in, and the key never comes back', async () => {
  const { send, calls } = harness()

  await send('PUT', '/keys/openai', { key: KEY })
  const res = await send('POST', '/realtime/openai/session', {
    model: 'gpt-realtime-mini',
    voice: 'cedar',
    language: 'pt-BR',
  })

  expect(res.status).toBe(200)
  const text = await res.text()

  expect(text).not.toContain(KEY)
  expect(JSON.parse(text)).toEqual({
    session: {
      provider: 'openai',
      model: 'gpt-realtime-mini',
      voice: 'cedar',
      secret: 'ek_fixture',
      expiresAt: new Date(1_800_000_000 * 1000).toISOString(),
      transport: 'webrtc',
      limits: { maxCallSeconds: 1800, silenceSeconds: 60 },
    },
  })
  const mint = calls.at(-1)!

  expect(mint.url).toBe('https://api.openai.com/v1/realtime/client_secrets')
  const sent = JSON.parse(bodyOf(mint)) as {
    expires_after: { seconds: number }
    session: { model: string; instructions: string; tools: { name: string }[]; audio: unknown }
  }

  expect(sent.expires_after.seconds).toBe(REALTIME_SECRET_SECONDS)
  expect(sent.session.model).toBe('gpt-realtime-mini')
  expect(sent.session.instructions).toContain('pt-BR')
  expect(sent.session.tools.map((tool) => tool.name)).toEqual([...OPERATOR_TOOL_NAMES])
  expect(sent.session.audio).toMatchObject({ output: { voice: 'cedar' } })
  expect(bodyOf(mint)).not.toContain(KEY)
})

test('without a picked model the call uses the newest one of the account', async () => {
  const { send, calls } = harness()

  await send('PUT', '/keys/openai', { key: KEY })
  const res = await send('POST', '/realtime/openai/session', {})

  expect(res.status).toBe(200)
  expect(JSON.parse(bodyOf(calls.at(-1))).session.model).toBe('gpt-realtime-2.1')
})

test('no key, a bad pick, a provider that is off or a key that stopped working never get a credential', async () => {
  const { send, calls, deps } = harness((url) =>
    url.endsWith('/client_secrets')
      ? new Response('{"error":"echo"}', { status: 401 })
      : new Response(null),
  )

  expect((await send('POST', '/realtime/openai/session', {})).status).toBe(409)
  await send('PUT', '/keys/openai', { key: KEY })
  const before = calls.length

  expect((await send('POST', '/realtime/openai/session', { voice: 'nobody' })).status).toBe(422)
  expect((await send('POST', '/realtime/openai/session', { model: 'bad model!' })).status).toBe(422)
  expect((await send('POST', '/realtime/google/session', {})).status).toBe(404)
  expect(calls).toHaveLength(before)
  const refused = await send('POST', '/realtime/openai/session', { model: 'gpt-realtime' })
  const body = await refused.text()

  expect(refused.status).toBe(409)
  expect(body).toContain('voice_key_invalid')
  expect(body).not.toContain('echo')
  expect([...deps.keys.values()][0]?.status).toBe('invalid')
})

test('a key the provider forbids live voice keeps working for everything else', async () => {
  const { send, deps } = harness((url) =>
    url.endsWith('/client_secrets')
      ? new Response('{"error":"echo"}', { status: 403 })
      : new Response(null),
  )

  await send('PUT', '/keys/openai', { key: KEY })
  const refused = await send('POST', '/realtime/openai/session', { model: 'gpt-realtime' })
  const body = await refused.text()

  expect(refused.status).toBe(409)
  expect(body).toContain('voice_no_realtime_model')
  expect(body).not.toContain('echo')
  expect([...deps.keys.values()][0]?.status).toBe('ok')
})

test('live calls are off with the switch off, and need the app session', async () => {
  const off = harness(undefined, { ...on, realtime: false })

  await off.send('PUT', '/keys/openai', { key: KEY })
  expect((await off.send('POST', '/realtime/openai/session', {})).status).toBe(404)
  expect((await off.send('GET', '/realtime/openai/options')).status).toBe(404)
  const { send } = harness()

  expect((await send('POST', '/realtime/openai/session', {}, 'nobody')).status).toBe(401)
})

test('call credentials are limited per person', async () => {
  const { send } = harness()

  await send('PUT', '/keys/openai', { key: KEY })
  for (let i = 0; i < VOICE_CALLS_PER_HOUR; i++) {
    expect((await send('POST', '/realtime/openai/session', { model: 'gpt-realtime' })).status).toBe(
      200,
    )
  }
  const limited = await send('POST', '/realtime/openai/session', { model: 'gpt-realtime' })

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

function fakeSocket(answers: (sent: { type: string }) => object[]) {
  const opened: { url: string; headers: Record<string, string>; sent: { type: string }[] } = {
    url: '',
    headers: {},
    sent: [],
  }
  const open: OpenPreviewSocket = (url, headers) => {
    const listeners = new Map<string, ((event: { data?: unknown }) => void)[]>()
    const emit = (type: string, data?: unknown) =>
      listeners.get(type)?.forEach((listener) => listener({ data }))

    opened.url = url
    opened.headers = headers
    queueMicrotask(() => emit('open'))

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

  deps.openPreviewSocket = socket.open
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

  deps.openPreviewSocket = fakeSocket((sent) =>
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
  deps.openPreviewSocket = fakeSocket(() => []).open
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
    deps.openPreviewSocket = fakeSocket((sent) =>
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

test('a cut-short live preview or a broken request never comes back as a sample', async () => {
  const { send, deps } = harness()
  const delta = Buffer.from([1, 2]).toString('base64')

  deps.openPreviewSocket = fakeSocket((sent) =>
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
  deps.openPreviewSocket = fakeSocket((sent) =>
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

  for (const path of ['/realtime/openai/session', '/realtime/openai/preview']) {
    for (const body of ['{"voice": ', '  ', '\uFEFF', '[]', 'null']) {
      expect((await calls.raw('POST', path, body)).status).toBe(400)
    }
  }
  expect(calls.calls).toHaveLength(before)
  const withBom = await calls.raw(
    'POST',
    '/realtime/openai/session',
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
  expect(operatorInstructions('en')).toContain('BOT UPDATE')
  expect(REALTIME_SECRET_SECONDS).toBeLessThanOrEqual(30)
})
