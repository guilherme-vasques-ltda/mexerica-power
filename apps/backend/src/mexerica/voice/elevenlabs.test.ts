import { expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'
import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'

import { elevenLabsVoices } from './account-voices'
import { savedBotVoice, sentBotVoice } from './bot-voice'
import { VOICE_IMPLEMENTED, voiceCapabilities } from './capabilities'
import { createMexericaVoiceRoutes } from './routes'
import { memoryDeps } from './test-doubles'

import type { MexericaVoiceSettings } from '@/config/mexerica-voice'

useReservedBoundary(noReservedBots)

const person = new ObjectId().toHexString()

useIdentity({
  authenticateToken: (token) =>
    Promise.resolve(
      token === 'fixture-person'
        ? { user: { id: person }, sessionId: 'fixture-app' }
        : token === 'fixture-cli'
          ? { user: { id: person }, cliToken: true }
          : null,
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
  botVoice: true,
}
const KEY = 'fixture-eleven-key-0123456789'
const RACHEL = 'Rach3lVoiceId00001'
const ADAM = 'AdamVoiceId0000002'
const voiceList = () =>
  Response.json({
    voices: [
      { voice_id: RACHEL, name: 'Rachel', category: 'premade' },
      { voice_id: ADAM, name: 'Adam\u0007 the narrator', category: 'cloned' },
      { voice_id: '../bad', name: 'Broken' },
    ],
    has_more: false,
  })
const mp3 = () =>
  new Response(new Uint8Array([0xff, 0xfb, 1, 2]), { headers: { 'Content-Type': 'audio/mpeg' } })

function harness(speech: () => Response = mp3, settings = on, list = voiceList) {
  const calls: { url: string; init?: RequestInit }[] = []
  const deps = memoryDeps({
    implemented: VOICE_IMPLEMENTED,
    upstream: (input, init) => {
      calls.push({ url: input, init })
      if (input.endsWith('/v2/voices?page_size=1'))
        return Promise.resolve(Response.json({ voices: [] }))
      if (input.includes('/v2/voices')) return Promise.resolve(list())
      if (input.includes('/models')) return Promise.resolve(Response.json({}))

      return Promise.resolve(speech())
    },
  })
  const app = createMexericaVoiceRoutes(settings, deps).onError(errorHandler)
  const send = (method: string, path: string, body?: unknown, token = 'fixture-person') =>
    app.request(path, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })

  return { calls, deps, send }
}

const headerOf = (init: RequestInit | undefined, name: string) =>
  new Headers(init?.headers).get(name)

test('an ElevenLabs key is checked by reading its voices, by header only, and never comes back', async () => {
  const { calls, send } = harness()
  const saved = await send('PUT', '/keys/elevenlabs', { key: KEY })
  const text = await saved.text()

  expect(saved.status).toBe(200)
  expect(text).not.toContain(KEY.slice(0, -4))
  expect(calls[0]?.url).toBe('https://api.elevenlabs.io/v2/voices?page_size=1')
  expect(calls[0]?.url).not.toContain(KEY)
  expect(headerOf(calls[0]?.init, 'xi-api-key')).toBe(KEY)
})

test('only the voices already in the account are offered, named, and the first is the default', async () => {
  const { calls, send } = harness()

  expect((await (await send('GET', '/speech/voices')).json()) as unknown).not.toHaveProperty(
    'voices.elevenlabs',
  )
  await send('PUT', '/keys/elevenlabs', { key: KEY })
  const answer = (await (await send('GET', '/speech/voices')).json()) as {
    voices: Record<
      string,
      { models: string[]; voices: string[]; labels?: Record<string, string>; chosen: unknown }
    >
  }

  expect(answer.voices.elevenlabs).toEqual({
    models: ['eleven_v4_turbo', 'eleven_v4'],
    voices: [RACHEL, ADAM],
    labels: { [RACHEL]: 'Rachel', [ADAM]: 'Adam the narrator' },
    chosen: { model: 'eleven_v4_turbo', voice: RACHEL },
  })
  expect(answer.voices.google?.voices[0]).toBe('Kore')
  expect(calls.every((call) => !call.init?.method || call.init.method === 'GET')).toBe(true)
})

test('a voice is saved only when it is in the account; an unknown one or model is refused', async () => {
  const { deps, send } = harness()

  await send('PUT', '/keys/elevenlabs', { key: KEY })
  expect(
    (await send('PUT', '/speech/voices/elevenlabs', { model: 'eleven_v4', voice: ADAM })).status,
  ).toBe(200)
  expect(deps.chosen.get(person)?.elevenlabs).toEqual({ model: 'eleven_v4', voice: ADAM })
  const unknown = await send('PUT', '/speech/voices/elevenlabs', { voice: 'NotInAccount0000' })

  expect(unknown.status).toBe(422)
  expect(((await unknown.json()) as { error: { code: string } }).error.code).toBe(
    'voice_choice_invalid',
  )
  for (const sent of [{ voice: '../x' }, { model: 'eleven_v9', voice: ADAM }])
    expect((await send('PUT', '/speech/voices/elevenlabs', sent)).status).toBe(422)
})

test('reading sends the text and model to the voice picked, and hands the audio straight back', async () => {
  const { calls, send } = harness()

  await send('PUT', '/keys/elevenlabs', { key: KEY })
  const spoken = await send('POST', '/speech', { provider: 'elevenlabs', text: 'Olá!' })

  expect(spoken.status).toBe(200)
  expect(spoken.headers.get('Content-Type')).toBe('audio/mpeg')
  expect([...new Uint8Array(await spoken.arrayBuffer())]).toEqual([0xff, 0xfb, 1, 2])
  const call = calls.at(-1)!

  expect(call.url).toBe(
    `https://api.elevenlabs.io/v1/text-to-speech/${RACHEL}?output_format=mp3_44100_128`,
  )
  expect(headerOf(call.init, 'xi-api-key')).toBe(KEY)
  expect(JSON.parse(call.init?.body as string)).toEqual({
    text: 'Olá!',
    model_id: 'eleven_v4_turbo',
  })
  const sample = await send('POST', '/speech', {
    provider: 'elevenlabs',
    text: 'Amostra',
    model: 'eleven_v4',
    voice: ADAM,
  })

  expect(sample.status).toBe(200)
  expect(calls.at(-1)?.url).toContain(`/text-to-speech/${ADAM}?`)
})

test('a refused key, no credit, a voice gone from the account and a limit each answer by code', async () => {
  const cases = [
    [401, 409, 'voice_key_invalid'],
    [402, 402, 'voice_provider_no_credit'],
    [404, 422, 'voice_voice_unavailable'],
    [429, 429, 'voice_provider_limited'],
    [500, 503, 'voice_provider_unreachable'],
  ] as const

  for (const [providerStatus, status, code] of cases) {
    const { deps, send } = harness(
      () => new Response(`{"detail":"${KEY}"}`, { status: providerStatus }),
    )

    await send('PUT', '/keys/elevenlabs', { key: KEY })
    const answer = await send('POST', '/speech', {
      provider: 'elevenlabs',
      text: 'Oi',
      voice: RACHEL,
    })
    const text = await answer.text()

    expect(answer.status).toBe(status)
    expect(JSON.parse(text).error.code).toBe(code)
    expect(text).not.toContain(KEY)
    expect(deps.keys.get(`${person}:elevenlabs`)?.status).toBe(
      code === 'voice_key_invalid' ? 'invalid' : 'ok',
    )
  }
})

test('Google and Grok tell an account without credit apart too', async () => {
  for (const provider of ['google', 'xai'] as const) {
    const { send } = harness(() => new Response('{}', { status: 402 }))

    await send('PUT', `/keys/${provider}`, { key: KEY })
    const answer = await send('POST', '/speech', { provider, text: 'Oi' })

    expect(answer.status).toBe(402)
    expect(((await answer.json()) as { error: { code: string } }).error.code).toBe(
      'voice_provider_no_credit',
    )
  }
})

test('an account with no voices reads nothing, and a CLI token cannot list or read', async () => {
  const { calls, send } = harness(mp3, on, () => Response.json({ voices: [] }))

  await send('PUT', '/keys/elevenlabs', { key: KEY })
  const answer = await send('POST', '/speech', { provider: 'elevenlabs', text: 'Oi' })

  expect(answer.status).toBe(422)
  expect(calls.some((call) => call.url.includes('/text-to-speech/'))).toBe(false)
  expect((await send('GET', '/speech/voices', undefined, 'fixture-cli')).status).toBe(403)
  expect(
    (await send('POST', '/speech', { provider: 'elevenlabs', text: 'Oi' }, 'fixture-cli')).status,
  ).toBe(403)
})

test('the voice list keeps only ids it may use and plain names, and never reads an error body', async () => {
  const voices = await elevenLabsVoices(KEY, () => Promise.resolve(voiceList()))

  expect(voices).toEqual([
    { id: RACHEL, name: 'Rachel' },
    { id: ADAM, name: 'Adam the narrator' },
  ])
  await expect(
    elevenLabsVoices(KEY, () => Promise.resolve(new Response(KEY, { status: 401 }))),
  ).rejects.toMatchObject({ code: 'voice_key_invalid' })
  await expect(
    elevenLabsVoices(KEY, () => Promise.resolve(new Response('<html>', { status: 200 }))),
  ).rejects.toMatchObject({ code: 'voice_provider_unreachable' })
})

test('a Bot reads with ElevenLabs only while the server offers it; off the list it is refused and read as the default', () => {
  const offer = voiceCapabilities(on)!
  const choice = {
    mode: 'custom',
    speaks: true,
    readAloud: { provider: 'elevenlabs', model: null, voice: RACHEL },
    live: { enabled: false },
  }

  expect(sentBotVoice(choice, offer)).toMatchObject({
    readAloud: { provider: 'elevenlabs', model: 'eleven_v4_turbo', voice: RACHEL },
  })
  expect(() =>
    sentBotVoice({ ...choice, readAloud: { provider: 'elevenlabs', voice: '' } }, offer),
  ).toThrow()
  const withoutIt = voiceCapabilities({ ...on, readAloudProviders: ['google', 'xai'] })!

  expect(() => sentBotVoice(choice, withoutIt)).toThrow(
    'This service does not read aloud on this server',
  )
  expect(savedBotVoice(choice, withoutIt)).toEqual({ mode: 'default', speaks: true })
  expect(savedBotVoice(choice, offer)).toMatchObject({ mode: 'custom' })
})
