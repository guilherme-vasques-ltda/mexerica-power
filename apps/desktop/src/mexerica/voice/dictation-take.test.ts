import assert from 'node:assert/strict'
import { test } from 'node:test'

import { sendTake, TakeDiscarded } from './dictation-take.ts'
import { saveVoiceToText, savedVoiceToText, voiceToTextAccount } from './voice-to-text.ts'

import type { VoiceCapabilities, VoiceKey } from './contract.ts'
import type { TakeDeps } from './dictation-take.ts'

const voice: VoiceCapabilities = {
  version: 1,
  call: [],
  keys: ['openai', 'google'],
  realtime: [],
  tts: [],
  stt: ['openai', 'google'],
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
    provider: async (_as, provider) => void sent.push(provider),
    server: async () => void sent.push('server'),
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
