import { expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'

import { pcmToWav } from './pcm-to-wav'
import { VOICE_SPEECH_PER_HOUR, createMexericaVoiceRoutes } from './routes'
import { SPEECH_MAX_AUDIO_BYTES, SPEECH_MAX_CHARS, synthesize } from './speech'
import { memoryDeps } from './test-doubles'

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
  realtime: false,
  tts: true,
  stt: false,
  maxCallSeconds: 1800,
  silenceSeconds: 60,
  silenceMaxSeconds: 300,
  maxCalls: 20,
  maxCallsPerPerson: 1,
}
const KEY = 'sk-fixture-0123456789abcdefWXYZ'
const bodyText = (init?: RequestInit) => (typeof init?.body === 'string' ? init.body : '')

function harness(answer: (url: string, init?: RequestInit) => Response, settings = on) {
  const calls: { url: string; init?: RequestInit }[] = []
  const deps = memoryDeps({
    upstream: (input, init) => {
      calls.push({ url: input, init })

      return Promise.resolve(
        input.endsWith('/models') || input.includes('/models?')
          ? new Response('{}')
          : answer(input, init),
      )
    },
  })
  const app = createMexericaVoiceRoutes(settings, deps).onError(errorHandler)
  const send = (method: string, path: string, body?: unknown) =>
    app.request(path, {
      method,
      headers: { Authorization: 'Bearer fixture-person', 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })

  return { app, calls, deps, send }
}

const mp3 = () =>
  new Response(new Uint8Array([0xff, 0xfb, 1, 2]), { headers: { 'Content-Type': 'audio/mpeg' } })

test('OpenAI and xAI audio is handed straight back with the person’s own key', async () => {
  for (const provider of ['openai', 'xai'] as const) {
    const { calls, send } = harness(mp3)

    await send('PUT', `/keys/${provider}`, { key: KEY })
    const spoken = await send('POST', '/speech', { provider, text: 'Olá, tudo bem?' })

    expect(spoken.status).toBe(200)
    expect(spoken.headers.get('Content-Type')).toBe('audio/mpeg')
    expect(spoken.headers.get('Cache-Control')).toBe('no-store')
    expect([...new Uint8Array(await spoken.arrayBuffer())]).toEqual([0xff, 0xfb, 1, 2])
    const call = calls.at(-1)!

    expect(call.url).toBe(
      provider === 'openai' ? 'https://api.openai.com/v1/audio/speech' : 'https://api.x.ai/v1/tts',
    )
    expect((call.init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${KEY}`)
    expect(bodyText(call.init)).toContain('Olá, tudo bem?')
    expect(bodyText(call.init)).not.toContain(KEY)
  }
})

test('Google audio comes back as a playable WAV, wrapping bare PCM', async () => {
  const pcm = new Uint8Array([1, 0, 2, 0])
  const wav = pcmToWav(pcm, 24_000)
  let reply: Uint8Array = wav
  const { calls, send } = harness(() =>
    Response.json({
      steps: [
        { content: [{ type: 'text', text: 'ignored' }] },
        {
          content: [
            {
              type: 'audio',
              mime_type: 'audio/L16;rate=24000',
              data: Buffer.from(reply).toString('base64'),
            },
          ],
        },
      ],
    }),
  )

  await send('PUT', '/keys/google', { key: KEY })
  for (const sent of [wav, pcm]) {
    reply = sent
    const spoken = await send('POST', '/speech', { provider: 'google', text: 'Bom dia' })

    expect(spoken.headers.get('Content-Type')).toBe('audio/wav')
    expect(new Uint8Array(await spoken.arrayBuffer())).toEqual(wav)
  }
  const call = calls.at(-1)

  expect(call?.url).toBe('https://generativelanguage.googleapis.com/v1beta/interactions')
  expect(call?.url).not.toContain(KEY)
  expect(JSON.parse(bodyText(call?.init))).toMatchObject({
    model: 'gemini-3.8-flash-tts',
    store: false,
    response_format: { type: 'audio' },
    input: [{ type: 'user_input', content: [{ type: 'text', text: 'Bom dia' }] }],
  })
})

test('no key, a broken key or text out of bounds never reach the provider', async () => {
  const { calls, deps, send } = harness(mp3)

  expect((await send('POST', '/speech', { provider: 'openai', text: 'oi' })).status).toBe(409)
  await send('PUT', '/keys/openai', { key: KEY })
  for (const text of ['', '   ', 'x'.repeat(SPEECH_MAX_CHARS + 1), 42]) {
    expect((await send('POST', '/speech', { provider: 'openai', text })).status).toBe(422)
  }
  expect((await send('POST', '/speech', { provider: 'acme', text: 'oi' })).status).toBe(404)
  const saved = await deps.store.get(person, 'openai')

  await deps.store.mark(person, 'openai', saved!.revision, 'invalid', new Date())
  expect((await send('POST', '/speech', { provider: 'openai', text: 'oi' })).status).toBe(409)
  expect(calls.filter((call) => call.url.includes('/speech'))).toHaveLength(0)
})

test('a key the provider stops accepting is marked, and its answer is not passed on', async () => {
  const { deps, send } = harness(() => new Response(`{"error":"bad key ${KEY}"}`, { status: 401 }))

  await send('PUT', '/keys/xai', { key: KEY })
  const refused = await send('POST', '/speech', { provider: 'xai', text: 'oi' })

  expect(refused.status).toBe(409)
  expect(await refused.text()).not.toContain(KEY)
  expect(deps.keys.get(`${person}:xai`)?.status).toBe('invalid')
})

test('read aloud is limited per person and off without its switch', async () => {
  const { send } = harness(mp3)

  await send('PUT', '/keys/openai', { key: KEY })
  for (let i = 0; i < VOICE_SPEECH_PER_HOUR; i++) {
    await (await send('POST', '/speech', { provider: 'openai', text: 'oi' })).arrayBuffer()
  }
  expect((await send('POST', '/speech', { provider: 'openai', text: 'oi' })).status).toBe(429)

  const off = harness(mp3, { ...on, tts: false })

  await off.send('PUT', '/keys/openai', { key: KEY })
  expect((await off.send('POST', '/speech', { provider: 'openai', text: 'oi' })).status).toBe(404)
})

/** An answer that keeps sending `chunk` bytes until it is cancelled, counting what was pulled. */
const endless = (chunk: number, type = 'audio/mpeg') => {
  const sent = { bytes: 0, cancelled: false }
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      sent.bytes += chunk
      controller.enqueue(new Uint8Array(chunk).fill(65))
    },
    cancel() {
      sent.cancelled = true
    },
  })

  return { sent, response: () => new Response(body, { headers: { 'Content-Type': type } }) }
}

test('the server stops reading audio above its limit, from every provider', async () => {
  const MiB = 1024 * 1024

  expect(SPEECH_MAX_AUDIO_BYTES).toBe(32 * MiB)
  // 4000 characters read slowly take about 6 minutes; 24 kHz 16-bit WAV is 48 000 bytes a second.
  expect(SPEECH_MAX_AUDIO_BYTES).toBeGreaterThan(10 * 60 * 48_000)
  for (const provider of ['openai', 'xai', 'google'] as const) {
    const audio = endless(MiB, provider === 'google' ? 'application/json' : 'audio/mpeg')
    const { send } = harness(audio.response)

    await send('PUT', `/keys/${provider}`, { key: KEY })
    const spoken = await send('POST', '/speech', { provider, text: 'Bom dia' })
    const read = spoken.status === 200 ? await spoken.arrayBuffer().catch(() => null) : null

    expect(read).toBeNull()
    expect(audio.sent.cancelled).toBe(true)
    expect(audio.sent.bytes).toBeLessThanOrEqual(
      Math.ceil((SPEECH_MAX_AUDIO_BYTES * 4) / 3) + 2 * MiB,
    )
  }
})

test('over HTTP the speech limit interrupts chunked audio but rejects a declared excess as JSON', async () => {
  const chunk = new Uint8Array(1024 * 1024)
  let left = SPEECH_MAX_AUDIO_BYTES + 1
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const bytes = chunk.subarray(0, left)

      controller.enqueue(bytes)
      left -= bytes.byteLength
      if (left === 0) controller.close()
    },
  })
  const { app, calls, send } = harness((_url, init) =>
    bodyText(init).includes('declared')
      ? new Response(chunk.subarray(0, 1), {
          headers: { 'Content-Length': String(SPEECH_MAX_AUDIO_BYTES + 1) },
        })
      : new Response(body),
  )

  await send('PUT', '/keys/xai', { key: KEY })
  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: app.fetch })
  const speak = (text: string) =>
    fetch(new URL('/speech', server.url), {
      method: 'POST',
      headers: { Authorization: 'Bearer fixture-person', 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'xai', text }),
    })

  try {
    const chunked = await speak('chunked')

    expect(chunked.status).toBe(200)
    expect(chunked.headers.get('content-length')).toBeNull()
    expect(chunked.headers.get('transfer-encoding')).toBe('chunked')
    const reader: ReadableStreamDefaultReader<Uint8Array> = chunked.body!.getReader()
    let received = 0

    await expect(
      (async () => {
        for (;;) {
          const { done, value } = await reader.read()

          if (done) return
          received += value.byteLength
        }
      })(),
    ).rejects.toBeInstanceOf(Error)
    expect(received).toBeGreaterThan(0)
    expect(received).toBeLessThanOrEqual(SPEECH_MAX_AUDIO_BYTES)
    expect(left).toBe(0)

    const declared = await speak('declared')

    expect(declared.status).toBe(503)
    expect(await declared.json()).toMatchObject({ error: { code: 'voice_audio_too_large' } })
    expect(calls.filter((call) => call.url.endsWith('/tts'))).toHaveLength(2)
  } finally {
    await server.stop(true)
  }
})

test('audio is refused by its declared size, its streamed size, or its decoded size', async () => {
  const answer =
    (body: ConstructorParameters<typeof Response>[0], headers: Record<string, string> = {}) =>
    () =>
      Promise.resolve(new Response(body, { headers }))
  const tooLarge = { code: 'voice_audio_too_large' }
  const stream = (size: number) =>
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (let left = size; left > 0; left -= 5)
          controller.enqueue(new Uint8Array(Math.min(5, left)))
        controller.close()
      },
    })
  const all = async (body: ReadableStream<Uint8Array> | Uint8Array) =>
    new Uint8Array(await new Response(body).arrayBuffer())

  const fits = await synthesize('openai', KEY, 'oi', answer(stream(16)), undefined, 16)

  expect((await all(fits.body)).byteLength).toBe(16)
  const streamed = await synthesize('openai', KEY, 'oi', answer(stream(17)), undefined, 16)

  await expect(all(streamed.body)).rejects.toMatchObject(tooLarge)
  await expect(
    synthesize(
      'xai',
      KEY,
      'oi',
      answer(new Uint8Array(17), { 'Content-Length': '17' }),
      undefined,
      16,
    ),
  ).rejects.toMatchObject(tooLarge)
  const google = (bytes: number) =>
    answer(
      JSON.stringify({ steps: [{ content: [{ data: Buffer.alloc(bytes).toString('base64') }] }] }),
    )

  expect(
    (await all((await synthesize('google', KEY, 'oi', google(100 - 44), undefined, 100)).body))
      .byteLength,
  ).toBe(100)
  await expect(
    synthesize('google', KEY, 'oi', google(100 - 43), undefined, 100),
  ).rejects.toMatchObject(tooLarge)
  const wavOf = (size: number) =>
    answer(
      JSON.stringify({
        steps: [
          {
            content: [
              { data: Buffer.from(pcmToWav(new Uint8Array(size - 44))).toString('base64') },
            ],
          },
        ],
      }),
    )

  expect(
    (await all((await synthesize('google', KEY, 'oi', wavOf(100), undefined, 100)).body))
      .byteLength,
  ).toBe(100)
  await expect(synthesize('google', KEY, 'oi', wavOf(101), undefined, 100)).rejects.toMatchObject(
    tooLarge,
  )
})

test('an account being deleted reads nothing aloud and keeps no key', async () => {
  const { calls, deps, send } = harness(mp3)

  await send('PUT', '/keys/openai', { key: KEY })
  const deleting = createMexericaVoiceRoutes(on, {
    ...deps,
    deletionPending: () => Promise.resolve(true),
    removeAll: (userId) => {
      for (const id of [...deps.keys.keys()]) if (id.startsWith(`${userId}:`)) deps.keys.delete(id)

      return Promise.resolve()
    },
  }).onError(errorHandler)
  const spoken = await deleting.request('/speech', {
    method: 'POST',
    headers: { Authorization: 'Bearer fixture-person', 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'openai', text: 'oi' }),
  })

  expect(spoken.status).toBe(409)
  expect(deps.keys.has(`${person}:openai`)).toBe(false)
  expect(calls.filter((call) => call.url.includes('/speech'))).toHaveLength(0)
})
