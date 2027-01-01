import assert from 'node:assert/strict'
import { test } from 'node:test'

import { atlasError } from '../../api/errors.ts'

import { parseVoiceCapabilities } from './contract.ts'
import { sendTake, TakeDiscarded } from './dictation-take.ts'
import { saveLocalDictation } from './local-dictation.ts'
import { saveModelSelection } from './model-selection.ts'
import {
  dictationMayWorkAgain,
  saveVoiceToText,
  savedVoiceToText,
  voiceToTextAccount,
} from './voice-to-text.ts'

import type { VoiceCapabilities, VoiceKey } from './contract.ts'
import type { TakeDeps } from './dictation-take.ts'

const voice: VoiceCapabilities = {
  version: 1,
  call: [],
  keys: ['openai', 'google'],
  realtime: [],
  tts: [],
  stt: ['openai', 'google'],
  speechVoices: [],
  limits: { maxCallSeconds: 1800, silenceSeconds: 60 },
}
const keys: VoiceKey[] = [
  { provider: 'google', last4: 'WXYZ', status: 'ok', checkedAt: '2026-12-05T12:00:00.000Z' },
]
const file = { filename: 'take.webm', bytes: new Uint8Array([1]), contentType: 'audio/webm' }

function memory() {
  const items = new Map<string, string>()

  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  }
}

function harness(server: string, storage = memory()) {
  const sent: string[] = []
  let release: () => void = () => {}
  const offerRead = new Promise<void>((resolve) => {
    release = resolve
  })
  const deps: TakeDeps = {
    userId: () => 'u1',
    account: (userId) => voiceToTextAccount(userId, server),
    signed: Promise.resolve({ account: `u1@${server}`, safe: true }),
    offer: async () => {
      await offerRead

      return { voice, keys, unknown: false }
    },
    storage,
    nuphos: async () => void sent.push('nuphos'),
    nuphosAs: async (as) => void sent.push(`nuphos as ${as}`),
    provider: async (_as, provider) => void sent.push(provider),
    server: async () => void sent.push('server'),
    local: async (wav) => void sent.push(`local ${wav.filename}`),
    toWav: async (take) => {
      sent.push(`wav ${take.filename}`)

      return { filename: 'take.wav', bytes: new Uint8Array([2]), contentType: 'audio/wav' }
    },
  }

  return { deps, sent, release, storage }
}

test('a pick belongs to the user on one server: the same id elsewhere is another account', () => {
  const storage = memory()
  const a = voiceToTextAccount('u1', 'https://a.example')
  const b = voiceToTextAccount('u1', 'https://b.example')

  saveVoiceToText(a, 'google', storage)
  saveVoiceToText(b, 'server', storage)

  assert.equal(savedVoiceToText(a, storage), 'google')
  assert.equal(savedVoiceToText(b, storage), 'server')
  assert.equal(voiceToTextAccount('u1', 'http://localhost:3000/'), 'u1@http://127.0.0.1:3000')
  assert.equal(voiceToTextAccount(undefined, 'https://a.example'), null)
})

test('A, then B with the same user id, then A again: A still sends to the provider it picked', async () => {
  const storage = memory()
  const a = harness('https://a.example', storage)
  const b = harness('https://b.example', storage)

  saveVoiceToText(voiceToTextAccount('u1', 'https://a.example'), 'google', storage)
  b.release()
  saveVoiceToText(voiceToTextAccount('u1', 'https://b.example'), 'server', storage)
  await sendTake(b.deps, 'team', file, undefined, () => false)
  a.release()
  await sendTake(a.deps, 'team', file, undefined, () => false)

  assert.deepEqual(b.sent, ['server'])
  assert.deepEqual(a.sent, ['google'])
})

test('explicit dictation uses the saved model, converts the recording and returns its text', async () => {
  const { deps, storage, sent } = harness('https://a.example')
  const account = voiceToTextAccount('u1', 'https://a.example')
  const key = { ...keys[0], provider: 'openrouter' as const }
  const model = {
    provider: 'openrouter',
    model: 'fixture/stt',
    funding: 'personal',
    audioFormats: ['wav'],
  } as const
  const result = { text: 'É a transcrição escolhida.', language: 'pt' }

  saveModelSelection(account, 'stt', model, storage)
  assert.deepEqual(
    await sendTake(
      {
        ...deps,
        offer: async () => ({
          voice: {
            ...voice,
            modelCatalog: { version: 1, tts: [], stt: [{ ...model, audioFormats: ['wav'] }] },
          },
          keys: [...keys, key],
          unknown: false,
        }),
        provider: async (as, provider, take, _prompt, reserve, _hints, picked) => {
          assert.equal(as, account)
          assert.equal(reserve, undefined)
          assert.deepEqual(
            [provider, take.filename, picked],
            ['openrouter', 'take.wav', 'fixture/stt'],
          )

          return result
        },
      },
      'team',
      file,
      undefined,
      () => false,
    ),
    result,
  )
  assert.deepEqual(sent, ['wav take.webm'])
})

test('a disconnected or unsupported explicit model never falls back to another provider or standard dictation', async () => {
  const { deps, storage, sent, release } = harness('https://a.example')
  const account = voiceToTextAccount('u1', 'https://a.example')
  const model = { provider: 'vercel', model: 'fixture/stt', funding: 'personal' } as const

  saveModelSelection(account, 'stt', model, storage)
  release()
  await assert.rejects(
    sendTake(deps, 'team', file, undefined, () => false),
    /model or voice/u,
  )
  await assert.rejects(
    sendTake(
      {
        ...deps,
        offer: async () => ({
          voice: { ...voice, modelCatalog: { version: 1, tts: [], stt: [model] } },
          keys,
          unknown: false,
        }),
      },
      'team',
      file,
      undefined,
      () => false,
    ),
    /voice key/u,
  )
  assert.deepEqual(sent, [])
})

test('a take discarded while the offer is read sends nothing', async () => {
  const { deps, sent, release } = harness('https://a.example')
  let discarded = false

  saveVoiceToText(voiceToTextAccount('u1', 'https://a.example'), 'google', deps.storage as never)
  const take = sendTake(deps, 'team', file, undefined, () => discarded)

  discarded = true
  release()

  await assert.rejects(take, TakeDiscarded)
  assert.deepEqual(sent, [])
})

test('personal dictation enables hints only when the server offers a known version', async () => {
  for (const version of [undefined, 1, 2]) {
    const { deps, release } = harness('https://a.example')
    const sent: (1 | undefined)[] = []

    release()
    await sendTake(
      {
        ...deps,
        offer: async () => ({
          voice: parseVoiceCapabilities({ voice: { ...voice, dictationHints: version } }),
          keys,
          unknown: false,
        }),
        provider: async (_as, _provider, _file, _prompt, _revision, hints) => void sent.push(hints),
      },
      undefined,
      file,
      'Mexerica',
      () => false,
    )

    assert.deepEqual(sent, [version === 1 ? 1 : undefined])
  }
})

test('a window whose account is not the one the app sends under sends nothing', async () => {
  const { deps, sent, release } = harness('https://a.example')

  release()
  await assert.rejects(
    sendTake(
      { ...deps, signed: Promise.resolve({ account: 'u1@https://b.example', safe: true }) },
      'team',
      file,
      undefined,
      () => false,
    ),
  )
  await assert.rejects(sendTake({ ...deps, signed: null }, 'team', file, undefined, () => false))
  assert.deepEqual(sent, [])
})

test('on plain HTTP the take is checked against the account that recorded it before anything else', async () => {
  const storage = memory()
  const a = voiceToTextAccount('u1', 'http://a.example')
  const { deps, sent } = harness('http://b.example', storage)

  saveVoiceToText(a, 'google', storage)
  // Recorded as A on HTTP; by the time it ends, the window is B, with no pick of its own.
  const moved = { ...deps, signed: Promise.resolve({ account: a!, safe: false }) }

  await assert.rejects(sendTake(moved, 'team', file, undefined, () => false))
  assert.deepEqual(sent, [])

  // Still A: its own pick decides, so a picked provider is refused and nothing is sent.
  const stayed = {
    ...moved,
    account: (userId: string) => voiceToTextAccount(userId, 'http://a.example'),
  }

  await assert.rejects(
    sendTake(stayed, 'team', file, undefined, () => false),
    /voice_/u,
  )
  assert.deepEqual(sent, [])

  // A with no pick: Nuphos' own request, under A only.
  saveVoiceToText(a, 'server', storage)
  await sendTake(stayed, 'team', file, undefined, () => false)
  assert.deepEqual(sent, [`nuphos as ${a}`])
})

test("in a personal chat, with no team, a take goes only to the person's own key", async () => {
  const { deps, sent, release } = harness('https://a.example')

  release()
  await sendTake(deps, undefined, file, undefined, () => false)
  assert.deepEqual(sent, ['google'])
})

test('in a personal chat, Standard dictation picked sends nothing and says to use your own key', async () => {
  const { deps, sent, release } = harness('https://a.example')

  saveVoiceToText(voiceToTextAccount('u1', 'https://a.example'), 'server', deps.storage as never)
  release()
  await assert.rejects(
    sendTake(deps, undefined, file, undefined, () => false),
    /own voice key/,
  )
  assert.deepEqual(sent, [])
})

test('in a personal chat on plain HTTP nothing is sent, not even to the server', async () => {
  const { deps, sent, release } = harness('http://a.example')

  deps.signed = Promise.resolve({ account: 'u1@http://a.example', safe: false })
  release()
  await assert.rejects(
    sendTake(deps, undefined, file, undefined, () => false),
    /HTTPS/,
  )
  assert.deepEqual(sent, [])
})

test('the added providers dictate with their own key; Muse gets the take as WAV first', async () => {
  const storage = memory()
  const h = harness('https://a.example', storage)
  const added: VoiceCapabilities = {
    ...voice,
    keys: ['openai', 'google', 'elevenlabs', 'meta'],
    dictation: { providers: ['deepgram', 'elevenlabs', 'meta'], museTerms: 1 },
  }
  const saved = (provider: 'deepgram' | 'elevenlabs' | 'meta') => ({
    provider,
    last4: 'WXYZ',
    status: 'ok' as const,
    checkedAt: '2026-12-05T12:00:00.000Z',
  })
  const deps: TakeDeps = {
    ...h.deps,
    offer: async () => ({
      voice: added,
      keys: [saved('deepgram'), saved('elevenlabs'), saved('meta')],
      unknown: false,
    }),
    provider: async (_as, provider, take) => void h.sent.push(`${provider} ${take.filename}`),
  }
  const account = voiceToTextAccount('u1', 'https://a.example')

  for (const provider of ['deepgram', 'elevenlabs', 'meta'] as const) {
    saveVoiceToText(account, provider, storage)
    await sendTake(deps, 'team', file, undefined, () => false)
  }
  assert.deepEqual(h.sent, [
    'deepgram take.webm',
    'elevenlabs take.webm',
    'wav take.webm',
    'meta take.wav',
  ])
})

test('an added provider the server stopped offering is refused, never swapped', async () => {
  const storage = memory()
  const h = harness('https://a.example', storage)

  saveVoiceToText(voiceToTextAccount('u1', 'https://a.example'), 'deepgram', storage)
  h.release()
  await assert.rejects(sendTake(h.deps, 'team', file, undefined, () => false))
  assert.deepEqual(h.sent, [])
})

test('a take cancelled while it turns into WAV for Muse is never sent', async () => {
  const storage = memory()
  const h = harness('https://a.example', storage)
  let cancelled = false
  const deps: TakeDeps = {
    ...h.deps,
    offer: async () => ({
      voice: { ...voice, keys: ['meta'], dictation: { providers: ['meta'], museTerms: 1 } },
      keys: [
        { provider: 'meta', last4: 'WXYZ', status: 'ok', checkedAt: '2026-12-05T12:00:00.000Z' },
      ],
      unknown: false,
    }),
    toWav: async (take) => {
      cancelled = true

      return h.deps.toWav(take)
    },
  }

  saveVoiceToText(voiceToTextAccount('u1', 'https://a.example'), 'meta', storage)
  await assert.rejects(
    sendTake(deps, 'team', file, undefined, () => cancelled),
    TakeDiscarded,
  )
  assert.deepEqual(h.sent, ['wav take.webm'])
})

test('a failed take says whether the same recording may still work', async () => {
  const again = async (failure: Error, change: Partial<TakeDeps> = {}) => {
    const { deps, release } = harness('https://a.example')
    const provider = () => Promise.reject(failure)

    release()

    return dictationMayWorkAgain(
      await sendTake({ ...deps, provider, ...change }, 't1', file, undefined, () => false).then(
        () => assert.fail('it was sent'),
        (err: unknown) => err,
      ),
    )
  }
  const coded = (code: string) => atlasError({ message: '', code })

  for (const code of [
    'voice_provider_unreachable',
    'voice_provider_timeout',
    'voice_provider_limited',
    'voice_provider_no_credit',
    'voice_unreachable',
    'internal_error',
  ])
    assert.equal(await again(coded(code)), true, code)
  assert.equal(await again(new Error('fetch failed')), true)
  assert.equal(await again(new Error('HTTP 502')), true)

  for (const code of [
    'voice_key_missing',
    'voice_key_invalid',
    'voice_provider_refused',
    'voice_recording_too_long',
    'recording_too_large',
    'voice_audio_invalid',
  ])
    assert.equal(await again(coded(code)), false, code)
  assert.equal(await again(new DOMException('Unable to decode audio data', 'EncodingError')), false)
  const other = { account: 'u2@https://a.example', safe: true }

  assert.equal(await again(new Error('not reached'), { signed: Promise.resolve(other) }), false)
  assert.equal(await again(new Error('not reached'), { signed: Promise.resolve(null) }), false)
})

test('dictation on this computer asks nothing of a server, whatever else was picked', async () => {
  const { deps, sent, storage } = harness('http://a.example')
  const account = voiceToTextAccount('u1', 'http://a.example')

  saveVoiceToText(account, 'google', storage)
  saveLocalDictation(account, true, storage)
  deps.signed = Promise.resolve({ account: account!, safe: false })
  deps.offer = async () => assert.fail('the offer was read')
  await sendTake(deps, 'team', file, undefined, () => false)
  await sendTake(deps, undefined, file, undefined, () => false)
  assert.deepEqual(sent, ['wav take.webm', 'local take.wav', 'wav take.webm', 'local take.wav'])

  await assert.rejects(
    sendTake(deps, 'team', file, undefined, () => true),
    TakeDiscarded,
  )
  assert.equal(sent.filter((route) => route.startsWith('local')).length, 2)
})

test('a failure on this computer never sends the recording to a service', async () => {
  const { deps, sent, release, storage } = harness('https://a.example')
  const account = voiceToTextAccount('u1', 'https://a.example')

  release()
  saveLocalDictation(account, true, storage)
  deps.local = async () => {
    throw new Error('__ATLAS_API_ERROR__{"message":"","code":"voice_local_missing"}')
  }
  await assert.rejects(
    sendTake(deps, 'team', file, undefined, () => false),
    /Download it again/,
  )
  assert.deepEqual(sent, ['wav take.webm'])

  saveLocalDictation(account, false, storage)
  await sendTake(deps, 'team', file, undefined, () => false)
  assert.equal(sent.at(-1), 'google')
})
