import { expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'

import { voiceCapabilities } from './capabilities'
import {
  MUSE_MAX_SECONDS,
  MUSE_TERMS_VERSION,
  dictationTranscriptOf,
  museWavSeconds,
} from './dictation'
import { createMexericaVoiceRoutes } from './routes'
import { memoryDeps } from './test-doubles'
import { TRANSCRIPTION_MAX_AUDIO_BYTES } from './transcription-upload'

import type { StoredVoiceKey } from './keys'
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
  metaDictationAuthorized: true,
  realtime: false,
  tts: false,
  stt: true,
  maxCallSeconds: 1800,
  silenceSeconds: 60,
  silenceMaxSeconds: 300,
  maxCalls: 20,
  maxCallsPerPerson: 1,
}
const KEY = 'fixture-dictation-key-0123456789'
const WEBM = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3])

/** A mono 16-bit PCM WAV of `seconds` at `rate`, the only audio Muse reads. */
function wav(seconds: number, rate = 24_000, channels = 1) {
  const data = Math.round(seconds * rate) * 2 * channels
  const bytes = new Uint8Array(44 + data)
  const view = new DataView(bytes.buffer)
  const text = (at: number, value: string) => {
    for (let i = 0; i < 4; i++) bytes[at + i] = value.charCodeAt(i)
  }

  text(0, 'RIFF')
  view.setUint32(4, 36 + data, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, channels, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2 * channels, true)
  view.setUint16(32, 2 * channels, true)
  view.setUint16(34, 16, true)
  text(36, 'data')
  view.setUint32(40, data, true)

  return bytes
}

const ANSWERS: Record<string, unknown> = {
  'api.deepgram.com': {
    results: {
      channels: [{ detected_language: 'pt', alternatives: [{ transcript: ' bom dia ' }] }],
    },
  },
  'api.elevenlabs.io': { text: ' bom dia ', language_code: 'por', language_probability: 0.9 },
  'api.meta.ai': { sessionId: 's', transcript: ' bom dia ', audioDurationMs: 1000, turns: [] },
}

function harness(
  settings: MexericaVoiceSettings = on,
  status = 200,
  consented = true,
  duringDictation?: (acceptances: Map<string, number>) => void,
) {
  const calls: { url: string; init?: RequestInit }[] = []
  const vault = new Map<string, StoredVoiceKey>()
  const accepted = new Map<string, number>()
  const deps = memoryDeps({
    consented: async () => consented,
    upstream: (input, init) => {
      calls.push({ url: input, init })
      if (input.includes('/models') || input.includes('/voices')) {
        return Promise.resolve(new Response('{}'))
      }
      duringDictation?.(accepted)
      const answer = ANSWERS[new URL(input).host]

      return Promise.resolve(
        new Response(status === 200 ? JSON.stringify(answer) : '{"detail":"provider text"}', {
          status,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
    },
    dictationKeys: {
      get: (userId, provider) => Promise.resolve(vault.get(`${userId}:${provider}`) ?? null),
      mark: (userId, provider, revision, status) => {
        const entry = vault.get(`${userId}:${provider}`)

        if (!entry || entry.revision !== revision) return Promise.resolve(false)
        vault.set(`${userId}:${provider}`, { ...entry, status })

        return Promise.resolve(true)
      },
    },
    museTerms: {
      accepted: (userId) => Promise.resolve(accepted.get(userId) ?? null),
      accept: (userId, version) => {
        accepted.set(userId, version)

        return Promise.resolve()
      },
      revoke: (userId: string) => {
        accepted.delete(userId)

        return Promise.resolve()
      },
    },
  })
  const app = createMexericaVoiceRoutes(settings, deps).onError(errorHandler)
  const send = (method: string, path: string, body?: unknown, token = 'fixture-person') =>
    app.request(path, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  const saveDeepgram = () =>
    vault.set(`${person}:deepgram`, {
      userId: person,
      provider: 'deepgram',
      secret: deps.sealer.seal(KEY),
      revision: 'r1',
      last4: KEY.slice(-4),
      status: 'ok',
      checkedAt: new Date(),
      updatedAt: new Date(),
    })
  const dictate = (
    provider: string,
    file: Blob = new Blob([WEBM], { type: 'audio/webm' }),
    version: number | null = MUSE_TERMS_VERSION,
  ) => {
    const form = new FormData()

    form.append('provider', provider)
    if (provider === 'meta' && version !== null) form.append('museTermsVersion', String(version))
    form.append('file', file, file.type === 'audio/wav' ? 'dictation.wav' : 'dictation.webm')

    return app.request('/transcription', {
      method: 'POST',
      headers: { Authorization: 'Bearer fixture-person' },
      body: form,
    })
  }
  const providerCalls = () =>
    calls.filter((call) => !call.url.includes('/models') && !call.url.includes('/voices'))

  return { calls, providerCalls, deps, vault, accepted, send, saveDeepgram, dictate }
}

const code = async (response: Response) =>
  ((await response.json()) as { error?: { code?: string } }).error?.code

test('the offer keeps v1 as it was and adds the new providers in their own optional field', () => {
  expect(voiceCapabilities(on)).toMatchObject({
    version: 1,
    stt: ['openai', 'google', 'xai'],
    keys: ['openai', 'google', 'xai', 'elevenlabs', 'meta'],
    dictation: { providers: ['deepgram', 'elevenlabs', 'meta'], museTerms: MUSE_TERMS_VERSION },
  })
  const only = voiceCapabilities({ ...on, dictationProviders: ['openai', 'deepgram'] })

  expect(only?.stt).toEqual(['openai'])
  expect(only?.dictation).toEqual({ providers: ['deepgram'] })
  expect(only?.keys).toEqual(['openai', 'google', 'xai'])
  expect(voiceCapabilities({ ...on, dictationProviders: [] })).not.toHaveProperty('dictation')
  expect(voiceCapabilities({ ...on, stt: false })).not.toHaveProperty('dictation')
  expect(voiceCapabilities({ ...on, dictationProviders: ['acme'] })?.stt).toEqual([])
})

test('each new provider dictates with the person’s key, and the key never comes back', async () => {
  const h = harness()

  h.saveDeepgram()
  expect((await h.send('PUT', '/keys/elevenlabs', { key: KEY })).status).toBe(200)
  expect((await h.send('PUT', '/keys/meta', { key: KEY })).status).toBe(200)
  expect(
    (await h.send('PUT', '/dictation/muse-terms', { version: MUSE_TERMS_VERSION })).status,
  ).toBe(200)

  const deepgram = await h.dictate('deepgram')
  const deepgramBody = await deepgram.text()

  expect(deepgram.status).toBe(200)
  expect(JSON.parse(deepgramBody)).toEqual({ text: 'bom dia', language: 'pt' })
  expect(deepgramBody).not.toContain(KEY)
  const deepgramCall = h.providerCalls().at(-1)!

  expect(deepgramCall.url).toContain('https://api.deepgram.com/v1/listen?model=nova-3')
  expect(deepgramCall.url).toContain('mip_opt_out=true')
  expect((deepgramCall.init?.headers as Record<string, string>).Authorization).toBe(`Token ${KEY}`)

  const eleven = await h.dictate('elevenlabs')

  expect(await eleven.json()).toEqual({ text: 'bom dia', language: 'por' })
  const elevenCall = h.providerCalls().at(-1)!
  const elevenForm = elevenCall.init?.body as FormData

  expect(elevenCall.url).toBe('https://api.elevenlabs.io/v1/speech-to-text')
  expect(elevenForm.get('model_id')).toBe('scribe_v3')
  expect((elevenCall.init?.headers as Record<string, string>)['xi-api-key']).toBe(KEY)

  const muse = await h.dictate('meta', new Blob([wav(1)], { type: 'audio/wav' }))

  expect(muse.status).toBe(200)
  expect(await muse.json()).toEqual({ text: 'bom dia', language: null })
  const museCall = h.providerCalls().at(-1)!
  const museForm = museCall.init?.body as FormData

  expect(museCall.url).toBe('https://api.meta.ai/v1/asr/transcribe')
  expect((museCall.init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${KEY}`)
  expect(JSON.parse(await (museForm.get('request') as Blob).text())).toEqual({
    mode: 'PUSH_TO_TALK',
    model: 'muse-voice-transcribe-1.0',
    audioEncoding: 'WAV',
  })
  expect(h.calls.every((call) => call.init?.redirect === 'error')).toBe(true)
})

test('Deepgram is read from the transcription vault, saved once, and marked there when refused', async () => {
  const h = harness(on, 401)

  expect(await code(await h.dictate('deepgram'))).toBe('voice_key_missing')
  h.saveDeepgram()
  const refused = await h.dictate('deepgram')

  expect(refused.status).toBe(409)
  expect(await code(refused)).toBe('voice_key_invalid')
  expect(h.vault.get(`${person}:deepgram`)?.status).toBe('invalid')
  expect(await code(await h.dictate('deepgram'))).toBe('voice_key_missing')
  expect(h.providerCalls()).toHaveLength(1)
})

test('no key, a refused key, no balance, a limit or a timeout each have their own code', async () => {
  const cases: [number, number, string][] = [
    [401, 409, 'voice_key_invalid'],
    [402, 402, 'voice_provider_no_credit'],
    [429, 429, 'voice_provider_limited'],
    [413, 413, 'recording_too_large'],
    [400, 415, 'voice_audio_invalid'],
    [500, 503, 'voice_provider_unreachable'],
  ]

  for (const [upstream, status, expected] of cases) {
    const h = harness(on, upstream)

    expect(await code(await h.dictate('elevenlabs'))).toBe('voice_key_missing')
    await h.send('PUT', '/keys/elevenlabs', { key: KEY })
    const answer = await h.dictate('elevenlabs')
    const text = await answer.text()

    expect(answer.status).toBe(status)
    expect(JSON.parse(text).error.code).toBe(expected)
    expect(text).not.toContain('provider text')
    expect(text).not.toContain(KEY)
  }
  const slow = harness()

  await slow.send('PUT', '/keys/elevenlabs', { key: KEY })
  slow.deps.upstream = () =>
    Promise.reject(Object.assign(new Error('late'), { name: 'TimeoutError' }))
  const late = await slow.dictate('elevenlabs')

  expect(late.status).toBe(503)
  expect(await code(late)).toBe('voice_provider_timeout')
})

test('a provider outside the list is refused with its own code and never called', async () => {
  const h = harness({ ...on, dictationProviders: ['openai', 'deepgram'] })

  h.saveDeepgram()
  for (const provider of ['elevenlabs', 'meta', 'google']) {
    const answer = await h.dictate(provider)

    expect(answer.status).toBe(409)
    expect(await code(answer)).toBe('voice_dictation_provider_unavailable')
  }
  expect((await h.dictate('acme')).status).toBe(404)
  expect(h.providerCalls()).toHaveLength(0)
})

test('listing Meta does not authorize this installation to use or check an existing key', async () => {
  const h = harness({
    ...on,
    metaDictationAuthorized: undefined,
    dictationProviders: ['meta', 'elevenlabs'],
  })

  await h.deps.store.put({
    userId: person,
    provider: 'meta',
    secret: h.deps.sealer.seal(KEY),
    revision: 'fixture-revision',
    last4: KEY.slice(-4),
    status: 'ok',
    checkedAt: new Date(),
    updatedAt: new Date(),
  })
  h.accepted.set(person, MUSE_TERMS_VERSION)

  expect(await (await h.send('GET', '/capabilities')).json()).toHaveProperty('voice.dictation', {
    providers: ['elevenlabs'],
  })
  expect((await h.send('PUT', '/keys/meta', { key: KEY })).status).toBe(404)
  expect((await h.send('POST', '/keys/meta/test')).status).toBe(404)
  expect(
    (await h.send('PUT', '/dictation/muse-terms', { version: MUSE_TERMS_VERSION })).status,
  ).toBe(409)
  expect(await code(await h.dictate('meta', new Blob([wav(1)], { type: 'audio/wav' })))).toBe(
    'voice_dictation_provider_unavailable',
  )
  expect(h.calls).toHaveLength(0)
  const revoked = await h.send('DELETE', '/dictation/muse-terms')

  expect(revoked.status).toBe(200)
  expect(await revoked.json()).toEqual({ version: MUSE_TERMS_VERSION, accepted: false })
  expect(h.accepted.has(person)).toBe(false)
})

test('Muse v1 or a revoked, missing or mismatched acceptance never releases audio', async () => {
  const h = harness()
  const audio = new Blob([wav(1)], { type: 'audio/wav' })

  expect(MUSE_TERMS_VERSION).toBe(2)
  await h.send('PUT', '/keys/meta', { key: KEY })
  h.accepted.set(person, 1)
  expect(await code(await h.send('PUT', '/dictation/muse-terms', { version: 1 }))).toBe(
    'voice_muse_terms_changed',
  )
  expect(await code(await h.dictate('meta', audio, 2))).toBe('voice_muse_terms_required')
  expect(h.providerCalls()).toHaveLength(0)

  expect((await h.send('PUT', '/dictation/muse-terms', { version: 2 })).status).toBe(200)
  expect(await code(await h.dictate('meta', audio, null))).toBe('voice_muse_terms_changed')
  expect(await code(await h.dictate('meta', audio, 1))).toBe('voice_muse_terms_changed')
  expect(h.providerCalls()).toHaveLength(0)
  expect((await h.dictate('meta', audio, 2)).status).toBe(200)
  expect(h.providerCalls()).toHaveLength(1)

  expect((await h.send('DELETE', '/dictation/muse-terms')).status).toBe(200)
  expect(await code(await h.dictate('meta', audio, 2))).toBe('voice_muse_terms_required')
  expect(h.providerCalls()).toHaveLength(1)
})

test('only a signed-in person can revoke, even with voice and the general consent disabled', async () => {
  const h = harness({ ...on, enabled: false }, 200, false)

  h.accepted.set(person, MUSE_TERMS_VERSION)
  const deny = await h.send('DELETE', '/dictation/muse-terms', undefined, 'not-signed-in')

  expect(deny.status).toBe(401)
  expect(h.accepted.get(person)).toBe(MUSE_TERMS_VERSION)
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const response = await h.send('DELETE', '/dictation/muse-terms')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ version: MUSE_TERMS_VERSION, accepted: false })
  }
  expect(h.accepted.has(person)).toBe(false)
  expect(h.calls).toHaveLength(0)
})

test('Muse does not hand the transcript back after consent was withdrawn during the request', async () => {
  const h = harness(on, 200, true, (accepted) => accepted.delete(person))

  await h.send('PUT', '/keys/meta', { key: KEY })
  await h.send('PUT', '/dictation/muse-terms', { version: MUSE_TERMS_VERSION })
  const answer = await h.dictate('meta', new Blob([wav(1)], { type: 'audio/wav' }))

  expect(await code(answer)).toBe('voice_muse_terms_required')
  expect(h.providerCalls()).toHaveLength(1)
})

test('Muse needs its notice accepted first, then only a mono PCM WAV up to ten minutes', async () => {
  const h = harness()

  await h.send('PUT', '/keys/meta', { key: KEY })
  const first = await h.dictate('meta', new Blob([wav(1)], { type: 'audio/wav' }))

  expect(first.status).toBe(409)
  expect(await code(first)).toBe('voice_muse_terms_required')
  expect(await (await h.send('GET', '/dictation/muse-terms')).json()).toEqual({
    version: MUSE_TERMS_VERSION,
    accepted: false,
  })
  const stale = await h.send('PUT', '/dictation/muse-terms', { version: MUSE_TERMS_VERSION + 1 })

  expect(await code(stale)).toBe('voice_muse_terms_changed')
  await h.send('PUT', '/dictation/muse-terms', { version: MUSE_TERMS_VERSION })
  expect(await code(await h.dictate('meta'))).toBe('voice_audio_invalid')
  expect(
    await code(await h.dictate('meta', new Blob([wav(1, 44_100)], { type: 'audio/wav' }))),
  ).toBe('voice_audio_invalid')
  const long = await h.dictate('meta', new Blob([wav(601, 16_000)], { type: 'audio/wav' }))

  expect(long.status).toBe(413)
  expect(await code(long)).toBe('voice_recording_too_long')
  expect(h.providerCalls()).toHaveLength(0)
  expect((await h.dictate('meta', new Blob([wav(2)], { type: 'audio/wav' }))).status).toBe(200)
  expect((await h.dictate('meta', new Blob([wav(2, 16_000)], { type: 'audio/wav' }))).status).toBe(
    200,
  )
})

test("ten minutes of Muse WAV fit the upload limit at 16 kHz, the app's rate, not at 24 kHz", () => {
  const tenMinutes = (rate: number) => 44 + MUSE_MAX_SECONDS * rate * 2

  expect(tenMinutes(16_000)).toBeLessThanOrEqual(TRANSCRIPTION_MAX_AUDIO_BYTES)
  expect(tenMinutes(24_000)).toBeGreaterThan(TRANSCRIPTION_MAX_AUDIO_BYTES)
})

test('Muse accepts 600 seconds at 24 kHz and refuses 601 before contacting Meta', async () => {
  const h = harness()

  await h.send('PUT', '/keys/meta', { key: KEY })
  await h.send('PUT', '/dictation/muse-terms', { version: MUSE_TERMS_VERSION })
  expect((await h.dictate('meta', new Blob([wav(600)], { type: 'audio/wav' }))).status).toBe(200)
  expect(await code(await h.dictate('meta', new Blob([wav(601)], { type: 'audio/wav' })))).toBe(
    'voice_recording_too_long',
  )
  expect(h.providerCalls()).toHaveLength(1)
})

test('a truncated Muse data chunk is not accepted as a shorter recording', () => {
  expect(museWavSeconds(wav(1).subarray(0, -2))).toBeNull()
})

test('Muse validates metadata chunks after the audio', () => {
  const recording = wav(1)
  const bytes = new Uint8Array(recording.byteLength + 10)

  bytes.set(recording)
  bytes.set(new TextEncoder().encode('JUNK'), recording.byteLength)
  const header = new DataView(bytes.buffer)

  header.setUint32(4, bytes.byteLength - 8, true)
  header.setUint32(recording.byteLength + 4, 2, true)
  expect(museWavSeconds(bytes)).toBe(1)
  header.setUint32(recording.byteLength + 4, 4, true)
  expect(museWavSeconds(bytes)).toBeNull()
})

test('a WAV is read by its header, and each answer shape gives only its text', () => {
  expect(museWavSeconds(wav(2.5))).toBe(2.5)
  expect(museWavSeconds(wav(1, 24_000, 2))).toBeNull()
  expect(museWavSeconds(wav(2, 16_000))).toBe(2)
  for (const rate of [8000, 22_050, 44_100, 48_000]) expect(museWavSeconds(wav(1, rate))).toBeNull()
  expect(museWavSeconds(WEBM)).toBeNull()
  expect(dictationTranscriptOf('meta', { text: 'x' })).toBeNull()
  expect(dictationTranscriptOf('elevenlabs', { text: 'oi', language_code: '<b>' })).toEqual({
    text: 'oi',
    language: null,
  })
  expect(dictationTranscriptOf('deepgram', { results: {} })).toBeNull()
})
