import { expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'

import { VOICE_IMPLEMENTED } from './capabilities'
import { voiceModelAdapters } from './external-audio'
import { createMexericaVoiceRoutes } from './routes'
import { memoryDeps } from './test-doubles'

import type { VoiceCapabilities } from './capabilities'
import type { VoiceRouteDeps } from './routes'
import type { MexericaVoiceSettings } from '@/config/mexerica-voice'

const person = new ObjectId().toHexString()
const now = new Date('2026-12-21T00:00:00Z')
const settings: MexericaVoiceSettings = {
  enabled: true,
  realtime: false,
  tts: true,
  stt: true,
  maxCallSeconds: 1800,
  silenceSeconds: 60,
  silenceMaxSeconds: 300,
  maxCalls: 20,
  maxCallsPerPerson: 1,
}

useIdentity({
  authenticateToken: (token) =>
    Promise.resolve(
      token === 'fixture-person' ? { user: { id: person }, sessionId: 'fixture-app' } : null,
    ),
})

function harness(activeSettings = settings, overrides: Partial<VoiceRouteDeps> = {}) {
  const calls: { url: string; init: RequestInit }[] = []
  const usage: Parameters<NonNullable<VoiceRouteDeps['meterVoice']>>[0][] = []
  const deps = memoryDeps({
    implemented: VOICE_IMPLEMENTED,
    voiceModelAdapters,
    now: () => now,
    meterVoice: async (use) => {
      usage.push(use)
    },
    upstream: async (url, init) => {
      calls.push({ url, init })

      if (url.endsWith('/speech'))
        return new Response(Uint8Array.of(0xff, 0xfb, 0x90), {
          headers: { 'Content-Type': 'audio/mpeg' },
        })
      if (url.endsWith('/speech-model')) return Response.json({ audio: '//uQ' })

      return Response.json({ text: 'bom dia' })
    },
    ...overrides,
  })
  const app = createMexericaVoiceRoutes(activeSettings, deps).onError(errorHandler)
  const send = (
    path: string,
    body?: FormData | Record<string, unknown>,
    method = body ? 'POST' : 'GET',
  ) =>
    app.request(path, {
      method,
      headers: {
        Authorization: 'Bearer fixture-person',
        ...(body && !(body instanceof FormData) && { 'Content-Type': 'application/json' }),
      },
      body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
    })

  void deps.store.put({
    userId: person,
    provider: 'openai',
    secret: deps.sealer.seal('fixture-openai-key'),
    revision: 'revision-1',
    last4: '-key',
    status: 'ok',
    checkedAt: now,
    updatedAt: now,
  })

  return { send, calls, usage, deps, app }
}

function take(model?: string, provider = 'openai') {
  const form = new FormData()

  form.set(model === undefined ? 'provider' : 'catalogProvider', provider)
  form.set('file', new File([Uint8Array.of(0x1a, 0x45, 0xdf, 0xa3)], 'test.webm'))
  if (model !== undefined) form.set('model', model)

  return form
}

test('catalog announces exact dictation models alongside the untouched v1 provider arrays', async () => {
  const { send } = harness()
  const answer = await (await send('/capabilities')).json()

  expect(answer).toMatchObject({
    voice: {
      version: 1,
      stt: ['openai', 'google', 'xai'],
      tts: ['google', 'xai', 'elevenlabs'],
      modelCatalog: {
        version: 1,
        dictationModels: { server: 'gpt-transcribe', openai: 'gpt-transcribe' },
        stt: expect.arrayContaining([
          { provider: 'openai', model: 'gpt-transcribe', funding: 'personal', keyStore: 'voice' },
        ]),
      },
    },
  })
})

test('an unknown explicit dictation model never reaches the provider, while N-1 still works', async () => {
  const { calls, send } = harness()
  const wrong = await send('/transcription', take('not-a-dictation-model'))

  expect(wrong.status).toBe(422)
  expect(await wrong.json()).toMatchObject({ error: { code: 'voice_choice_invalid' } })
  expect(calls).toHaveLength(0)

  for (const model of [undefined, 'gpt-transcribe']) {
    const reading = await send('/transcription', take(model))

    expect(reading.status).toBe(200)
    expect(await reading.json()).toMatchObject({ text: 'bom dia' })
    expect((calls.at(-1)?.init.body as FormData).get('model')).toBe('gpt-transcribe')
  }
})

test('explicit direct TTS sends the selected model and voice until the official cutoff', async () => {
  const body = {
    catalogVersion: 1,
    provider: 'openai',
    model: 'gpt-4o-mini-tts',
    voice: 'cedar',
    text: 'Oi',
  }
  const { calls, send, usage } = harness()
  const catalog = (await (await send('/capabilities')).json()) as { voice: VoiceCapabilities }
  const response = await send('/speech', body)

  expect(catalog.voice.modelCatalog?.tts).toContainEqual(
    expect.objectContaining({
      provider: 'openai',
      model: body.model,
      availableUntil: '2027-01-06T00:00:00.000Z',
    }),
  )
  expect(response.status).toBe(200)
  expect(await response.bytes()).toEqual(Uint8Array.of(0xff, 0xfb, 0x90))
  const sent = calls[0]?.init.body

  expect(typeof sent === 'string' && JSON.parse(sent)).toMatchObject({
    model: body.model,
    voice: body.voice,
  })
  expect(usage).toMatchObject([{ provider: 'openai', model: body.model, payerUserId: person }])

  const closed = harness(settings, { now: () => new Date('2027-01-06T00:00:00Z') })

  expect((await closed.send('/speech', body)).status).toBe(422)
  expect(closed.calls).toHaveLength(0)
})

test('ElevenLabs selection really changes the multipart model and usage attribution', async () => {
  const { send, calls, usage, deps } = harness()

  await deps.store.put({
    userId: person,
    provider: 'elevenlabs',
    secret: deps.sealer.seal('fixture-eleven-key'),
    revision: 'revision-1',
    last4: '-key',
    status: 'ok',
    checkedAt: now,
    updatedAt: now,
  })

  expect((await send('/transcription', take('scribe_v2', 'elevenlabs'))).status).toBe(200)
  expect((calls[0]?.init.body as FormData).get('model_id')).toBe('scribe_v2')
  expect(usage).toMatchObject([{ provider: 'elevenlabs', model: 'scribe_v2', payerUserId: person }])
})

test('gateway keys require a personal connection and appear only in the negotiated key list', async () => {
  const { send, calls, usage } = harness()
  const { voice } = (await (await send('/capabilities')).json()) as { voice: VoiceCapabilities }
  const model = 'qwen/qwen-audio-3.1-tts-plus'
  const option = voice.modelCatalog!.tts.find(
    (item) => item.provider === 'openrouter' && item.model === model,
  )
  const vercel = voice.modelCatalog!.tts.find(
    (item) => item.provider === 'vercel' && item.model === 'elevenlabs/eleven-v4',
  )
  const choice = { provider: 'openrouter', model, voice: option!.voices![0] }
  const vercelChoice = { provider: 'vercel', model: vercel!.model, voice: vercel!.voices![0] }
  const read = { catalogVersion: 1, ...choice, text: 'Oi' }
  const key = 'fixture-openrouter-key'

  expect((await send('/speech', read)).status).toBe(409)
  expect(calls).toHaveLength(0)
  expect((await send('/keys/openrouter', { key }, 'PUT')).status).toBe(200)
  expect(await (await send('/keys')).json()).toMatchObject({ keys: [{ provider: 'openai' }] })
  const list = await (await send('/keys?catalogVersion=1')).json()

  expect(list).toMatchObject({
    keys: [{ provider: 'openai' }, { provider: 'openrouter', last4: '-key', status: 'ok' }],
  })
  expect(JSON.stringify(list)).not.toContain(key)
  expect((await send('/speech', { ...read, voice: 'unknown' })).status).toBe(422)
  expect((await send('/speech', { ...read, ...vercelChoice })).status).toBe(409)
  expect((await send('/speech', { ...read, botId: 'fixture' })).status).toBe(422)
  expect(calls).toHaveLength(1)

  expect((await send('/speech', read)).status).toBe(200)
  expect(
    (await send('/speech/preview', { catalogVersion: 1, choice, language: 'pt-BR' })).status,
  ).toBe(200)
  expect((await send('/transcription', take('openai/gpt-transcribe', 'openrouter'))).status).toBe(
    200,
  )
  expect((await send('/keys/vercel', { key: 'fixture-vercel-key-1234' }, 'PUT')).status).toBe(200)
  const vercelRead = await send('/speech', { ...read, ...vercelChoice })

  expect(vercelRead.status).toBe(200)
  expect(await vercelRead.bytes()).toEqual(Uint8Array.of(0xff, 0xfb, 0x90))
  expect((await send('/transcription', take('openai/gpt-transcribe', 'vercel'))).status).toBe(200)
  expect(
    calls.filter(({ init }) => init.method === 'POST').map(({ url }) => new URL(url).pathname),
  ).toEqual([
    '/api/v1/audio/speech',
    '/api/v1/audio/speech',
    '/api/v1/audio/transcriptions',
    '/v4/ai/speech-model',
    '/v4/ai/transcription-model',
  ])
  expect(usage.map(({ provider, model, payerUserId }) => [provider, model, payerUserId])).toEqual([
    ['openrouter', model, person],
    ['openrouter', model, person],
    ['openrouter', 'openai/gpt-transcribe', person],
    ['vercel', 'elevenlabs/eleven-v4', person],
    ['vercel', 'openai/gpt-transcribe', person],
  ])
  expect((await send('/keys/openrouter', undefined, 'DELETE')).status).toBe(204)
  expect((await send('/speech', read)).status).toBe(409)
})

test('disabled providers and a reached personal cap make no new gateway calls', async () => {
  const disabled = harness({ ...settings, dictationProviders: [], readAloudProviders: [] })
  const capabilities = (await (await disabled.send('/capabilities')).json()) as {
    voice: VoiceCapabilities
  }

  expect(capabilities.voice.modelCatalog).toEqual({
    version: 1,
    tts: [],
    stt: [],
    dictationModels: { server: 'gpt-transcribe' },
  })
  expect(
    (await disabled.send('/keys/openrouter', { key: 'fixture-openrouter-key' }, 'PUT')).status,
  ).toBe(404)
  expect(disabled.calls).toHaveLength(0)

  const capped = harness(
    { ...settings, cost: true },
    {
      cost: {
        caps: { read: async () => 1, save: async () => {} },
        usage: async () => [
          { block: 'readAloud', provider: 'xai', model: null, amount: 1_000_000, uses: 1 },
        ],
      },
    },
  )

  expect(
    (await capped.send('/transcription', take('openai/gpt-transcribe', 'openrouter'))).status,
  ).toBe(429)
  expect(capped.calls).toHaveLength(0)
})

test('Qwen dictation stays off until the switch list names it', async () => {
  const { send, calls } = harness()
  const { voice } = (await (await send('/capabilities')).json()) as { voice: VoiceCapabilities }

  expect(voice.modelCatalog!.stt.some(({ provider }) => provider === 'qwen')).toBe(false)
  expect(voice.modelCatalog!.tts.some(({ provider }) => provider === 'qwen')).toBe(false)
  expect((await send('/keys/qwen', { key: 'fixture-qwen-key-1234' }, 'PUT')).status).toBe(404)
  expect((await send('/transcription', take('qwen-audio-4-asr', 'qwen'))).status).toBe(422)
  expect(calls).toHaveLength(0)
})

test('Qwen dictates on the personal key, within its length limit and the monthly cap', async () => {
  const listed = { ...settings, dictationProviders: ['openai', 'qwen'] }
  const upstream = {
    upstream: async (url: string) =>
      url.endsWith('/models')
        ? Response.json({ data: [] })
        : Response.json({ text: 'bom dia', usage: { duration: 7 } }),
  }
  const { send, usage, deps } = harness(listed, upstream)
  const recording = (seconds: string) => {
    const form = take('qwen-audio-4-asr', 'qwen')

    form.set('seconds', seconds)

    return form
  }

  expect((await send('/transcription', recording('6'))).status).toBe(409)
  expect((await send('/keys/qwen', { key: 'fixture-qwen-key-1234' }, 'PUT')).status).toBe(200)
  expect((await deps.store.get(person, 'qwen'))?.last4).toBe('1234')
  const long = await send('/transcription', recording('301'))

  expect(long.status).toBe(413)
  expect(await long.json()).toMatchObject({ error: { code: 'voice_recording_too_long' } })
  expect(usage).toHaveLength(0)
  const answer = await send('/transcription', recording('6'))

  expect(answer.status).toBe(200)
  expect(await answer.json()).toEqual({ text: 'bom dia', language: null })
  expect(usage).toMatchObject([
    { provider: 'qwen', model: 'qwen-audio-4-asr', payerUserId: person, units: { seconds: 7 } },
  ])

  const capped = harness(
    { ...listed, cost: true },
    {
      cost: {
        caps: { read: async () => 1, save: async () => {} },
        usage: async () => [
          {
            block: 'dictation',
            provider: 'qwen',
            model: 'qwen-audio-4-asr',
            amount: 34_000,
            uses: 1,
          },
        ],
      },
    },
  )

  expect((await capped.send('/transcription', recording('6'))).status).toBe(429)
  expect(capped.calls).toHaveLength(0)
})

test('Qwen reads aloud only where listed, on the personal key, and is metered', async () => {
  const { send, usage } = harness(
    { ...settings, readAloudProviders: ['qwen'] },
    {
      upstream: async (url) =>
        url.endsWith('/models')
          ? Response.json({ data: [] })
          : new Response('data:{"output":{"audio":{"data":"//uQ"}}}\n\n', {
              headers: { 'Content-Type': 'text/event-stream' },
            }),
    },
  )
  const body = {
    catalogVersion: 1,
    provider: 'qwen',
    model: 'qwen-audio-4-tts',
    voice: 'longanlingxin_v4',
    text: 'Oi',
  }

  expect((await send('/speech', body)).status).toBe(409)
  expect((await send('/keys/qwen', { key: 'fixture-qwen-key-1234' }, 'PUT')).status).toBe(200)
  const answer = await send('/speech', body)

  expect(answer.status).toBe(200)
  expect(await answer.bytes()).toEqual(Uint8Array.of(0xff, 0xfb, 0x90))
  expect(usage).toMatchObject([
    { provider: 'qwen', model: 'qwen-audio-4-tts', payerUserId: person, units: { chars: 2 } },
  ])
})
