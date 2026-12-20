import { expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'

import { VOICE_TRANSCRIPTIONS_PER_HOUR, createMexericaVoiceRoutes } from './routes'
import { TRANSCRIPTION_MAX_ANSWER_BYTES, transcriptOf } from './transcription'
import { TRANSCRIPTION_MAX_PROMPT_CHARS, recordingOf } from './transcription-upload'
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
  tts: false,
  stt: true,
  maxCallSeconds: 1800,
  silenceSeconds: 60,
  silenceMaxSeconds: 300,
  maxCalls: 20,
  maxCallsPerPerson: 1,
}
const KEY = 'sk-fixture-0123456789abcdefWXYZ'
const AUDIO = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3])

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
  const put = (provider: string) =>
    app.request(`/keys/${provider}`, {
      method: 'PUT',
      headers: { Authorization: 'Bearer fixture-person', 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: KEY }),
    })
  const dictate = (
    fields: { provider?: string; prompt?: string },
    file: Blob | null = new Blob([AUDIO], { type: 'audio/webm;codecs=opus' }),
  ) => {
    const form = new FormData()

    for (const [name, value] of Object.entries(fields)) form.append(name, value)
    if (file) form.append('file', file, file instanceof File ? file.name : 'dictation.webm')

    return app.request('/transcription', {
      method: 'POST',
      headers: { Authorization: 'Bearer fixture-person' },
      body: form,
    })
  }

  return { calls, deps, put, dictate }
}

const json = (body: unknown) => () =>
  new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } })

test('OpenAI and xAI transcribe the recording with the person’s own key', async () => {
  for (const [provider, answer, url] of [
    [
      'openai',
      { text: ' Olá, tudo bem? ', languages: [{ code: 'pt' }] },
      'https://api.openai.com/v1/audio/transcriptions',
    ],
    ['xai', { text: 'Olá, tudo bem?', language: 'pt' }, 'https://api.x.ai/v1/stt'],
  ] as const) {
    const { calls, put, dictate } = harness(json(answer))

    await put(provider)
    const heard = await dictate({ provider, prompt: 'Mexerica, Codex' })

    expect(heard.status).toBe(200)
    expect(heard.headers.get('Cache-Control')).toBe('no-store')
    expect(await heard.json()).toEqual({ text: 'Olá, tudo bem?', language: 'pt' })
    const call = calls.at(-1)!

    expect(call.url).toBe(url)
    expect(call.init?.redirect).toBe('error')
    expect((call.init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${KEY}`)
    const form = call.init?.body as FormData
    const file = form.get('file') as File

    expect([...new Uint8Array(await file.arrayBuffer())]).toEqual([...AUDIO])
    expect(file.type).toBe('audio/webm')
    expect([...form.keys()].at(-1)).toBe('file')
    expect(form.get('prompt')).toBe(provider === 'openai' ? 'Mexerica, Codex' : null)
  }
})

test('Google gets the recording inline and its text comes back', async () => {
  const { calls, put, dictate } = harness(
    json({
      steps: [
        { content: [{ type: 'thought', text: 'ignored' }] },
        {
          content: [
            { type: 'text', text: 'Olá, ' },
            { type: 'text', text: 'tudo bem?' },
          ],
        },
      ],
    }),
  )

  await put('google')
  const heard = await dictate({ provider: 'google' })

  expect(heard.status).toBe(200)
  expect(await heard.json()).toEqual({ text: 'Olá, tudo bem?', language: null })
  const call = calls.at(-1)!
  const body = JSON.parse(call.init?.body as string) as {
    model: string
    store: boolean
    input: { type: string; data: string; mime_type: string }[]
  }

  expect(call.url).toBe('https://generativelanguage.googleapis.com/v1beta/interactions')
  expect((call.init?.headers as Record<string, string>)['x-goog-api-key']).toBe(KEY)
  expect(body.store).toBe(false)
  expect(body.input).toEqual([
    { type: 'audio', data: Buffer.from(AUDIO).toString('base64'), mime_type: 'audio/webm' },
  ])
  expect(call.init?.body as string).not.toContain(KEY)
  expect(transcriptOf('google', { output_text: ' oi ' })).toEqual({ text: 'oi', language: null })
  // Chinese is named as the Nuphos route names it, so the apps convert it to Traditional.
  for (const code of ['zh', 'zh-CN', 'cmn', 'chinese'])
    expect(transcriptOf('openai', { text: '这里', languages: [{ code }] })).toEqual({
      text: '这里',
      language: 'chinese',
    })
  expect(transcriptOf('xai', { text: '这里', language: 'zh' })?.language).toBe('chinese')
  expect(transcriptOf('xai', { text: 'oi', language: 'pt' })?.language).toBe('pt')
})

test('no key, a broken key, no recording or a format the providers do not read never reach them', async () => {
  const { calls, deps, put, dictate } = harness(json({ text: 'oi' }))

  expect((await dictate({ provider: 'openai' })).status).toBe(409)
  await put('openai')
  expect((await dictate({ provider: 'openai' }, null)).status).toBe(400)
  expect((await dictate({ provider: 'openai' }, new Blob([], { type: 'audio/webm' }))).status).toBe(
    400,
  )
  expect(
    (await dictate({ provider: 'openai' }, new File([AUDIO], 'page.html', { type: 'text/html' })))
      .status,
  ).toBe(415)
  expect((await dictate({ provider: 'elevenlabs' })).status).toBe(409)
  expect((await dictate({ provider: 'acme' })).status).toBe(404)
  expect((await dictate({})).status).toBe(404)
  const saved = await deps.store.get(person, 'openai')

  await deps.store.mark(person, 'openai', saved!.revision, 'invalid', new Date())
  expect((await dictate({ provider: 'openai' })).status).toBe(409)
  expect(calls.filter((call) => !call.url.includes('/models'))).toHaveLength(0)
})

test('a recording above the provider’s limit is refused before it is sent', async () => {
  const big = (bytes: number) => new File([new Uint8Array(bytes)], 'a.webm', { type: 'audio/webm' })

  expect(
    await recordingOf(big(14 * 1024 * 1024), 'google').catch((e: { status: number }) => e.status),
  ).toMatchObject({ bytes: expect.any(Uint8Array) })
  expect(
    await recordingOf(big(14 * 1024 * 1024 + 1), 'google').catch(
      (e: { status: number }) => e.status,
    ),
  ).toBe(413)
  expect(
    await recordingOf(big(25 * 1024 * 1024 + 1), 'openai').catch(
      (e: { status: number }) => e.status,
    ),
  ).toBe(413)

  const { calls, put, dictate } = harness(json({ text: 'oi' }))

  await put('openai')
  const refused = await dictate({ provider: 'openai' }, big(26 * 1024 * 1024))

  expect(refused.status).toBe(413)
  expect(calls.filter((call) => !call.url.includes('/models'))).toHaveLength(0)
})

test('spelling hints are cut to their limit', async () => {
  const { calls, put, dictate } = harness(json({ text: 'oi', languages: [] }))

  await put('openai')
  expect(await (await dictate({ provider: 'openai', prompt: 'x'.repeat(2000) })).json()).toEqual({
    text: 'oi',
    language: null,
  })
  expect((calls.at(-1)!.init?.body as FormData).get('prompt') as string).toHaveLength(
    TRANSCRIPTION_MAX_PROMPT_CHARS,
  )
})

test('a key the provider stops accepting is marked, and its answer is not passed on', async () => {
  const { deps, put, dictate } = harness(
    () => new Response(`{"error":"bad key ${KEY}"}`, { status: 401 }),
  )

  await put('xai')
  const refused = await dictate({ provider: 'xai' })

  expect(refused.status).toBe(409)
  expect(await refused.text()).not.toContain(KEY)
  expect(deps.keys.get(`${person}:xai`)?.status).toBe('invalid')
})

test('a key refused only for this model stays usable for the rest of voice', async () => {
  const { deps, put, dictate } = harness(
    () => new Response(`{"error":"no access ${KEY}"}`, { status: 403 }),
  )

  await put('openai')
  const refused = await dictate({ provider: 'openai' })

  expect(refused.status).toBe(409)
  expect(((await refused.json()) as { error: { code: string } }).error.code).toBe(
    'voice_provider_refused',
  )
  expect(deps.keys.get(`${person}:openai`)?.status).toBe('ok')
})

test('a limited, broken or oversized answer is never passed on', async () => {
  const cases: [() => Response, number][] = [
    [() => new Response('{}', { status: 429 }), 429],
    [() => new Response(`secret ${KEY}`, { status: 500 }), 503],
    [() => new Response('not json'), 503],
    [json({ languages: [] }), 503],
    [() => new Response(JSON.stringify({ text: 'x'.repeat(TRANSCRIPTION_MAX_ANSWER_BYTES) })), 503],
  ]

  for (const [answer, status] of cases) {
    const { put, dictate } = harness(answer)

    await put('openai')
    const heard = await dictate({ provider: 'openai' })

    const text = await heard.text()

    expect({ status: heard.status, text }).toMatchObject({ status })
    expect(text).not.toContain(KEY)
  }
})

test('voice to text is limited per person and off without its switch', async () => {
  const { put, dictate } = harness(json({ text: 'oi' }))

  await put('openai')
  for (let i = 0; i < VOICE_TRANSCRIPTIONS_PER_HOUR; i++) {
    expect((await dictate({ provider: 'openai' })).status).toBe(200)
  }
  expect((await dictate({ provider: 'openai' })).status).toBe(429)

  for (const settings of [
    { ...on, stt: false },
    { ...on, enabled: false, stt: false },
  ]) {
    const off = harness(json({ text: 'oi' }), settings)

    await off.put('openai')
    expect((await off.dictate({ provider: 'openai' })).status).toBe(404)
    expect(off.calls.filter((call) => !call.url.includes('/models'))).toHaveLength(0)
  }
})

test('the per-person limit counts every upload before it is parsed, with or without a key', async () => {
  const { app, calls, dictate } = (() => {
    const made = harness(json({ text: 'oi' }))

    return { ...made, app: createMexericaVoiceRoutes(on, made.deps).onError(errorHandler) }
  })()

  for (let i = 0; i < VOICE_TRANSCRIPTIONS_PER_HOUR; i++) {
    expect((await dictate({ provider: 'openai' })).status).toBe(409)
  }
  // Not a form at all: parsed, it would be a 400.
  const refused = await app.request('/transcription', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer fixture-person',
      'Content-Type': 'multipart/form-data; boundary=B',
    },
    body: 'not a form',
  })

  expect(refused.status).toBe(429)
  expect(calls.filter((call) => !call.url.includes('/models'))).toHaveLength(0)
})

test('without AI sharing consent nothing is sent', async () => {
  const { calls, deps, put } = harness(json({ text: 'oi' }))

  await put('openai')
  const app = createMexericaVoiceRoutes(on, {
    ...deps,
    consented: () => Promise.resolve(false),
  }).onError(errorHandler)
  const form = new FormData()

  form.append('provider', 'openai')
  form.append('file', new Blob([AUDIO], { type: 'audio/webm' }), 'dictation.webm')
  const refused = await app.request('/transcription', {
    method: 'POST',
    headers: { Authorization: 'Bearer fixture-person' },
    body: form,
  })

  expect(refused.status).toBe(403)
  expect(calls.filter((call) => !call.url.includes('/models'))).toHaveLength(0)
})

test('an account being deleted transcribes nothing and keeps no key', async () => {
  const { calls, deps, put } = harness(json({ text: 'oi' }))

  await put('openai')
  const deleting = createMexericaVoiceRoutes(on, {
    ...deps,
    deletionPending: () => Promise.resolve(true),
    removeAll: (userId) => {
      for (const id of [...deps.keys.keys()]) if (id.startsWith(`${userId}:`)) deps.keys.delete(id)

      return Promise.resolve()
    },
  }).onError(errorHandler)
  const form = new FormData()

  form.append('provider', 'openai')
  form.append('file', new Blob([AUDIO], { type: 'audio/webm' }), 'dictation.webm')
  const heard = await deleting.request('/transcription', {
    method: 'POST',
    headers: { Authorization: 'Bearer fixture-person' },
    body: form,
  })

  expect(heard.status).toBe(409)
  expect(deps.keys.has(`${person}:openai`)).toBe(false)
  expect(calls.filter((call) => !call.url.includes('/models'))).toHaveLength(0)
})
