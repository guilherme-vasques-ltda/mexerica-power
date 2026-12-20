import { expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'

import { VOICE_IMPLEMENTED, voiceCapabilities } from './capabilities'
import { createMexericaVoiceRoutes } from './routes'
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
  stt: true,
  maxCallSeconds: 1800,
  silenceSeconds: 60,
  silenceMaxSeconds: 300,
  maxCalls: 20,
  maxCallsPerPerson: 1,
  dictationProviders: ['openai', 'google', 'xai'],
}
const off: MexericaVoiceSettings = { ...on, readAloudProviders: ['none'] }

test('Google, Grok and ElevenLabs read aloud by default; OpenAI stays off and ElevenLabs never dictates', () => {
  expect(voiceCapabilities(on)).toMatchObject({
    keys: ['openai', 'google', 'xai', 'elevenlabs'],
    tts: ['google', 'xai', 'elevenlabs'],
    speechVoices: ['google', 'xai', 'elevenlabs'],
    stt: ['openai', 'google', 'xai'],
  })
})

test('the switch list keeps only the providers it names, and ElevenLabs keys only while it reads', () => {
  expect(voiceCapabilities({ ...on, readAloudProviders: ['xai'] })).toMatchObject({
    keys: ['openai', 'google', 'xai'],
    tts: ['xai'],
    speechVoices: ['xai'],
  })
  expect(voiceCapabilities(off)).toMatchObject({
    keys: ['openai', 'google', 'xai'],
    tts: [],
    speechVoices: [],
    stt: ['openai', 'google', 'xai'],
  })
  expect(voiceCapabilities({ ...on, tts: false })).toMatchObject({ tts: [], speechVoices: [] })
})

test('with the list off, reading aloud and its voice choice answer as off, and no provider is called', async () => {
  const calls: string[] = []
  const deps = memoryDeps({
    implemented: VOICE_IMPLEMENTED,
    upstream: (input) => {
      calls.push(input)

      return Promise.resolve(new Response(new Uint8Array([0xff, 0xfb, 1])))
    },
  })
  const app = createMexericaVoiceRoutes(off, deps).onError(errorHandler)
  const send = (method: string, path: string, body?: unknown) =>
    app.request(path, {
      method,
      headers: { Authorization: 'Bearer fixture-person', 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })

  for (const provider of ['openai', 'google', 'xai', 'elevenlabs'] as const)
    await deps.store.put({
      userId: person,
      provider,
      secret: deps.sealer.seal('fixture-key'),
      revision: 'r1',
      last4: '-key',
      status: 'ok',
      checkedAt: deps.now(),
      updatedAt: deps.now(),
    })

  for (const provider of ['openai', 'google', 'xai', 'elevenlabs']) {
    expect((await send('POST', '/speech', { provider, text: 'Oi' })).status).toBe(404)
    expect((await send('PUT', `/speech/voices/${provider}`, { voice: 'Kore' })).status).toBe(404)
  }
  expect((await send('GET', '/speech/voices')).status).toBe(404)
  expect(
    (await send('PUT', '/keys/elevenlabs', { key: 'fixture-key-0123456789abcdef' })).status,
  ).toBe(404)
  const offer = (await (await send('GET', '/capabilities')).json()) as {
    voice: { tts: string[]; stt: string[] }
  }

  expect(offer.voice.tts).toEqual([])
  expect(offer.voice.stt).toEqual(['openai', 'google', 'xai'])
  expect(calls).toEqual([])
})

test('OpenAI is never read with, even with a working key and the list on', async () => {
  const calls: string[] = []
  const deps = memoryDeps({
    implemented: VOICE_IMPLEMENTED,
    upstream: (input) => {
      calls.push(input)

      return Promise.resolve(new Response(new Uint8Array([0xff, 0xfb, 1])))
    },
  })
  const app = createMexericaVoiceRoutes(on, deps).onError(errorHandler)

  await deps.store.put({
    userId: person,
    provider: 'openai',
    secret: deps.sealer.seal('fixture-key'),
    revision: 'r1',
    last4: '-key',
    status: 'ok',
    checkedAt: deps.now(),
    updatedAt: deps.now(),
  })
  const spoken = await app.request('/speech', {
    method: 'POST',
    headers: { Authorization: 'Bearer fixture-person', 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'openai', text: 'Oi' }),
  })

  expect(spoken.status).toBe(404)
  expect(calls).toEqual([])
})
