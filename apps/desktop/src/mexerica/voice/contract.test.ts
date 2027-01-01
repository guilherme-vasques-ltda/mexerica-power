import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  capabilitiesFromResponse,
  isVoiceKeyOwnerRequest,
  keysOnlyToRemove,
  offerForOrigin,
  parseVoiceCapabilities,
  parseVoiceKey,
  parseVoiceKeys,
  readJsonUpTo,
  readUpTo,
  savedKeysAfterRead,
  speechAudioType,
  unknownVoiceFailure,
  VOICE_OFFLINE,
  VOICE_SPEECH_MAX_BYTES,
  VoiceAnswerTooLarge,
  voiceOriginIsSafe,
} from './contract.ts'
import { parseTranscript } from './transcript.ts'
import { availableVoiceKeyProviders } from '../../../shared/mexerica/voice/model-catalog.ts'

const offer = {
  version: 1,
  call: [],
  keys: [],
  realtime: [],
  tts: [],
  stt: [],
  speechVoices: [],
  limits: { maxCallSeconds: 1800, silenceSeconds: 60 },
}

test('reads the version 1 offer of a server with voice on', () => {
  assert.deepEqual(parseVoiceCapabilities({ voice: offer }), offer)
})

test('the read-aloud voice choice is offered only where the server says, never on an older one', () => {
  const { speechVoices: _, ...older } = offer

  assert.deepEqual(parseVoiceCapabilities({ voice: older })?.speechVoices, [])
  assert.deepEqual(
    parseVoiceCapabilities({ voice: { ...offer, speechVoices: ['xai', 'deepgram'] } })
      ?.speechVoices,
    ['xai'],
  )
  assert.throws(() =>
    capabilitiesFromResponse(200, JSON.stringify({ voice: { ...offer, speechVoices: 'xai' } })),
  )
})

test('the personal model catalog is additive and does not add providers to Live or Bots', () => {
  const modelCatalog = {
    dictationModels: { server: 'gpt-transcribe', openai: 'gpt-transcribe' },
    version: 1,
    tts: [
      {
        provider: 'openai',
        model: 'gpt-tts',
        maxChars: 2000,
        voices: ['alloy'],
        funding: 'personal',
        availableUntil: '2027-01-06T00:00:00.000Z',
      },
      { provider: 'openrouter', model: 'qwen/tts', voices: ['Cherry'], funding: 'personal' },
    ],
    stt: [{ provider: 'deepgram', model: 'nova-3', funding: 'personal' }],
  }
  const parsed = parseVoiceCapabilities({ voice: { ...offer, modelCatalog } })

  assert.deepEqual(parsed?.modelCatalog, modelCatalog)
  assert.deepEqual(parsed?.keys, [])
  assert.deepEqual(parsed?.realtime, [])
  assert.deepEqual(offerForOrigin('http://remote.example', parsed)?.modelCatalog, undefined)
  assert.deepEqual(
    parseVoiceCapabilities({ voice: { ...offer, modelCatalog: { ...modelCatalog, version: 2 } } }),
    offer,
  )
})

test('Qwen joins the catalog and the saved keys only where the server offers it', () => {
  const entry = { provider: 'qwen', model: 'qwen-audio-4-asr', funding: 'personal' }
  const modelCatalog = { version: 1, tts: [], stt: [entry] }
  const voice = parseVoiceCapabilities({ voice: { ...offer, modelCatalog } })

  assert.deepEqual(availableVoiceKeyProviders(voice ?? null), ['qwen'])
  assert.deepEqual(availableVoiceKeyProviders(parseVoiceCapabilities({ voice: offer }) ?? null), [])
})

test('the screen in blocks shows only where the server announces it, and an older server keeps the earlier one', () => {
  assert.equal(parseVoiceCapabilities({ voice: offer })?.settingsV2, undefined)
  assert.equal(parseVoiceCapabilities({ voice: { ...offer, settingsV2: true } })?.settingsV2, true)
  for (const value of [false, 'true', 2, null, {}])
    assert.equal(
      parseVoiceCapabilities({ voice: { ...offer, settingsV2: value } })?.settingsV2,
      undefined,
    )
  const { settingsV2: _announced, ...rest } =
    parseVoiceCapabilities({ voice: { ...offer, settingsV2: true } }) ?? {}

  assert.deepEqual(rest, parseVoiceCapabilities({ voice: offer }))
})

test('cost shows only where the server announces it, and the rest of the offer reads as before', () => {
  assert.equal(parseVoiceCapabilities({ voice: offer })?.cost, undefined)
  for (const value of [true, '1', 2, null, {}])
    assert.equal(parseVoiceCapabilities({ voice: { ...offer, cost: value } })?.cost, undefined)
  const { cost, ...rest } = parseVoiceCapabilities({ voice: { ...offer, cost: 1 } }) ?? {}

  assert.equal(cost, 1)
  assert.deepEqual(rest, parseVoiceCapabilities({ voice: offer }))
})

test('a server with voice off or without voice leaves it hidden', () => {
  assert.equal(parseVoiceCapabilities({}), null)
  assert.equal(parseVoiceCapabilities(null), null)
  assert.equal(parseVoiceCapabilities({ voice: { ...offer, version: 2 } }), null)
})

test('a newer server that offers more stays usable with what this app knows', () => {
  const newer = {
    ...offer,
    call: ['speech', 'video'],
    keys: ['openai', 'deepgram'],
    tts: ['google', 'deepgram'],
    extra: true,
  }

  assert.deepEqual(parseVoiceCapabilities({ voice: newer }), {
    ...offer,
    call: ['speech'],
    keys: ['openai'],
    tts: ['google'],
  })
})

test('an offer without its limits is refused instead of being guessed', () => {
  for (const limits of [
    undefined,
    {},
    { maxCallSeconds: 0, silenceSeconds: 60 },
    { maxCallSeconds: 1800, silenceSeconds: '60' },
  ]) {
    assert.equal(parseVoiceCapabilities({ voice: { ...offer, limits } }), null)
  }
})

test('an old server or a refused sign-in leaves voice hidden, whatever the body', () => {
  assert.equal(capabilitiesFromResponse(404, '<html>Not Found</html>'), null)
  assert.equal(capabilitiesFromResponse(404, ''), null)
  assert.equal(capabilitiesFromResponse(403, '{"error":{"code":"session_required"}}'), null)
  assert.equal(capabilitiesFromResponse(200, '{}'), null)
  assert.throws(
    () => capabilitiesFromResponse(200, '{"voice":{"version":1,"stt":["google"]}}'),
    /Unreadable/,
  )
  assert.throws(() => capabilitiesFromResponse(200, '{"error":{"code":"x"}}'), /Unreadable/)
  const limits = '"limits":{"maxCallSeconds":1800,"silenceSeconds":60}'

  assert.throws(
    () => capabilitiesFromResponse(200, `{"voice":{"version":1,"stt":"google",${limits}}}`),
    /Unreadable/,
  )
  assert.throws(
    () => capabilitiesFromResponse(200, `{"voice":{"version":1,"stt":["google",7],${limits}}}`),
    /Unreadable/,
  )
  assert.deepEqual(
    capabilitiesFromResponse(200, `{"voice":{"version":1,"stt":[],${limits}}}`)?.stt,
    [],
  )
  assert.deepEqual(
    capabilitiesFromResponse(200, `{"voice":{"version":1,"stt":["google","next"],${limits}}}`)?.stt,
    ['google'],
  )
  assert.throws(() => capabilitiesFromResponse(200, 'not json'), /Unreadable/)
  assert.throws(() => capabilitiesFromResponse(200, '<html>Sign in</html>'), /Unreadable/)
  assert.throws(() => capabilitiesFromResponse(200, '{"voice":{"vers'), /Unreadable/)
  assert.throws(() => capabilitiesFromResponse(200, ''), /Unreadable/)
  assert.deepEqual(capabilitiesFromResponse(200, JSON.stringify({ voice: offer })), offer)
  assert.throws(() => capabilitiesFromResponse(502, '<html>Bad Gateway</html>'), /HTTP 502/)
})

test('saved keys show only what the server shows, and an unknown provider is left out', () => {
  const key = {
    provider: 'openai',
    last4: 'WXYZ',
    status: 'ok',
    checkedAt: '2026-12-05T12:00:00.000Z',
  }

  assert.deepEqual(
    parseVoiceKeys({
      keys: [key, { ...key, provider: 'deepgram' }],
    }),
    [key],
  )
  assert.throws(() => parseVoiceKeys({ keys: [key, { ...key, last4: 'sk-whole-key' }] }))
  assert.throws(() => parseVoiceKeys({ keys: [{ ...key, checkedAt: undefined }] }))
  for (const broken of [null, {}, 7, { ...key, provider: '' }, { ...key, provider: 1 }])
    assert.throws(() => parseVoiceKeys({ keys: [broken] }))
  assert.throws(() => parseVoiceKeys({}))
  assert.deepEqual(parseVoiceKey({ key }), key)
  assert.throws(() => parseVoiceKey({ key: { ...key, status: 'unknown' } }))
})

test('voice keys and text go only to an HTTPS server or to this computer', () => {
  for (const safe of [
    'https://api.example.test',
    'http://localhost:3000',
    'http://127.0.0.1:8787',
    'http://[::1]:3000',
  ])
    assert.equal(voiceOriginIsSafe(safe), true, safe)
  for (const unsafe of [
    'http://api.example.test',
    'http://192.168.1.20:3000',
    'http://localhost.example.test',
    'http://127.0.0.2',
    'ws://localhost',
    'not a url',
  ])
    assert.equal(voiceOriginIsSafe(unsafe), false, unsafe)
})

test('on a plain HTTP server the offer only says why voice is off, with nothing to use', () => {
  const full = parseVoiceCapabilities({
    voice: {
      ...offer,
      call: ['speech'],
      keys: ['openai'],
      tts: ['openai'],
      stt: ['openai'],
      speechVoices: ['openai'],
    },
  })

  assert.deepEqual(offerForOrigin('https://api.example.test', full), full)
  assert.deepEqual(offerForOrigin('http://api.example.test', full), {
    ...offer,
    insecureServer: true,
  })
  assert.equal(offerForOrigin('http://api.example.test', null), null)
})

test('an answer is read only up to its limit, declared or not', async () => {
  const chunked = (size: number) => {
    let left = size
    let cancelled = false
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (left <= 0) return controller.close()
        const part = Math.min(left, 5)

        left -= part
        controller.enqueue(new Uint8Array(part).fill(7))
      },
      cancel() {
        cancelled = true
      },
    })

    return { res: new Response(body), cancelled: () => cancelled }
  }

  assert.equal((await readUpTo(chunked(16).res, 16)).byteLength, 16)
  const over = chunked(1000)

  await assert.rejects(readUpTo(over.res, 16), VoiceAnswerTooLarge)
  assert.equal(over.cancelled(), true)
  await assert.rejects(
    readUpTo(new Response(new Uint8Array(17), { headers: { 'content-length': '17' } }), 16),
    VoiceAnswerTooLarge,
  )
  assert.equal(VOICE_SPEECH_MAX_BYTES, 32 * 1024 * 1024)
})

test('JSON answers and errors are read only up to 256 KiB, and only audio counts as audio', async () => {
  assert.deepEqual(await readJsonUpTo(Response.json({ error: { code: 'x' } })), {
    error: { code: 'x' },
  })
  const huge = new Response(`{"pad":"${'x'.repeat(256 * 1024)}"}`)

  assert.equal(await readJsonUpTo(huge), null)
  assert.equal(await readJsonUpTo(new Response('<html>')), null)
  assert.equal(speechAudioType('audio/mpeg'), 'audio/mpeg')
  assert.equal(speechAudioType('Audio/WAV'), 'audio/wav')
  for (const other of [null, '', 'application/json', 'text/html; charset=utf-8'])
    assert.equal(speechAudioType(other), null)
})

test('with voice off, AI sharing withdrawn or a plain HTTP server, saved keys can still be removed', () => {
  const saved = parseVoiceKeys({
    keys: [{ provider: 'openai', last4: 'WXYZ', status: 'ok', checkedAt: '2026-12-05T12:00:00Z' }],
  })
  const managed = parseVoiceCapabilities({ voice: { ...offer, keys: ['openai'] } })

  assert.deepEqual(keysOnlyToRemove(null, saved), saved)
  assert.deepEqual(
    keysOnlyToRemove(offerForOrigin('http://api.example.test', managed), saved),
    saved,
  )
  assert.deepEqual(keysOnlyToRemove(managed, saved), [])
})

test('a server error or a lost connection keeps the saved keys and offers a retry; a refusal has none', () => {
  const saved = parseVoiceKeys({
    keys: [{ provider: 'openai', last4: 'WXYZ', status: 'ok', checkedAt: '2026-12-05T12:00:00Z' }],
  })

  assert.equal(unknownVoiceFailure(503), VOICE_OFFLINE)
  assert.equal(unknownVoiceFailure(500), VOICE_OFFLINE)
  assert.equal(unknownVoiceFailure(404), 'voice_unreachable')

  const first = savedKeysAfterRead([], saved)
  const failed = savedKeysAfterRead(first.keys, { code: unknownVoiceFailure(503) })

  assert.deepEqual(failed, { keys: saved, offline: true })
  assert.deepEqual(savedKeysAfterRead([], { code: unknownVoiceFailure(503) }), {
    keys: [],
    offline: true,
  })
  assert.deepEqual(savedKeysAfterRead(failed.keys, saved), { keys: saved, offline: false })
  assert.deepEqual(savedKeysAfterRead(saved, { code: 'not_found' }), { keys: [], offline: false })
  assert.deepEqual(savedKeysAfterRead(saved, { code: unknownVoiceFailure(404) }), {
    keys: [],
    offline: false,
  })
})

test('seeing and removing saved keys carry no AI sharing notice; every other voice call does', () => {
  assert.equal(isVoiceKeyOwnerRequest('GET', '/mexerica-voice/keys'), true)
  assert.equal(isVoiceKeyOwnerRequest('DELETE', '/mexerica-voice/keys/openai'), true)
  for (const [method, path] of [
    ['PUT', '/mexerica-voice/keys/openai'],
    ['POST', '/mexerica-voice/keys/openai/test'],
    ['GET', '/mexerica-voice/capabilities'],
    ['POST', '/mexerica-voice/speech'],
    ['DELETE', '/mexerica-voice/keys/deepgram'],
    ['DELETE', '/mexerica-voice/keys/openai/extra'],
  ])
    assert.equal(isVoiceKeyOwnerRequest(method, path), false, `${method} ${path}`)
})

test('a transcript is only the server’s text and language', () => {
  assert.deepEqual(parseTranscript({ text: 'Olá', language: 'pt' }), {
    text: 'Olá',
    language: 'pt',
  })
  assert.deepEqual(parseTranscript({ text: '', language: '' }), { text: '', language: null })
  assert.equal(parseTranscript({ language: 'pt' }), null)
  assert.equal(parseTranscript('<html>'), null)
  assert.equal(parseTranscript(null), null)
})
