import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

const seen: { url: string; init: RequestInit }[] = []
const noop = () => {}

mock.module('electron', { namedExports: { BrowserWindow: {} } })
mock.module('../atlas/voice.ts', { namedExports: { voiceTranscribe: noop } })
mock.module('./voice-transcription.ts', {
  namedExports: {
    dictationAccount: noop,
    transcribeAsNuphos: noop,
    transcribeOnServer: noop,
    transcribeWithProvider: noop,
  },
})
mock.module('../account-request.ts', {
  namedExports: {
    signedIn: async () => ({
      token: 'fixture-session',
      api: 'https://example.test',
      userId: 'fixture-user',
    }),
    accountSignal: () => new AbortController().signal,
    stillCurrent: noop,
  },
})

const { voiceChannels } = await import('./voice.ts')

test('opted-in speech carries only a revision and reports reserve use only for an opted-in request', async () => {
  const bodies: unknown[] = []

  globalThis.fetch = (_url, init) => {
    bodies.push(JSON.parse(String(init?.body)))

    return Promise.resolve(
      new Response(Uint8Array.from([1]), {
        headers: { 'content-type': 'audio/wav', 'x-mexerica-voice-reserve': 'used' },
      }),
    )
  }
  const scoped = await voiceChannels['mexerica:speakAsBot'](
    undefined,
    'test',
    'team',
    'bot',
    'reply',
    'current',
    'current',
  )
  const normal = await voiceChannels['mexerica:speak'](undefined, 'test', 'elevenlabs', 'reply')

  assert.deepEqual(bodies, [
    {
      botId: 'bot',
      text: 'reply',
      ifRevision: 'current',
      reserveVersion: 1,
      reserveRevision: 'current',
    },
    { provider: 'elevenlabs', text: 'reply' },
  ])
  assert.equal(scoped.reserveUsed, true)
  assert.equal(normal.reserveUsed, undefined)
})

test('editing the account reserve uses the account that opened the settings and refuses a different one', async () => {
  const requests: unknown[] = []

  globalThis.fetch = (_url, init) => {
    requests.push(JSON.parse(String(init?.body)))

    return Promise.resolve(new Response(JSON.stringify({ value: null, revision: 'next' })))
  }
  const patch = voiceChannels['mexerica:saveVoiceReserve']

  await assert.rejects(
    patch(undefined, 'readAloud', null, 'old', 'another-user@https://example.test'),
    /account changed/i,
  )
  await patch(undefined, 'readAloud', null, 'old', 'fixture-user@https://example.test')
  assert.deepEqual(requests, [{ value: null, ifRevision: 'old' }])
})

test('the conversation sends only the saved Bot and text; previews use the caller’s choice and language only', async () => {
  globalThis.fetch = (_url, init) => {
    seen.push({ url: String(_url), init: init ?? {} })

    return Promise.resolve(
      new Response(Uint8Array.from([82, 73, 70, 70]), {
        headers: { 'content-type': 'audio/wav' },
      }),
    )
  }
  const read = await voiceChannels['mexerica:speakAsBot'](
    undefined,
    'request',
    'team/a',
    'bot/b',
    'fixture text',
    'read-revision',
  )
  const preview = await voiceChannels['mexerica:readVoicePreview'](
    undefined,
    'request',
    {
      provider: 'xai',
      model: null,
      voice: 'eve',
      tuning: { speed: 1.15 },
      botId: 'not sent',
    },
    'pt-BR',
  )

  assert.deepEqual([...read.audio], [82, 73, 70, 70])
  assert.equal(preview.type, 'audio/wav')
  assert.deepEqual(
    seen.map(({ url, init }) => [url, init.redirect, init.cache, JSON.parse(String(init.body))]),
    [
      [
        'https://example.test/mexerica-voice/speech?teamId=team%2Fa',
        'error',
        'no-store',
        { botId: 'bot/b', text: 'fixture text', ifRevision: 'read-revision' },
      ],
      [
        'https://example.test/mexerica-voice/speech/preview',
        'error',
        'no-store',
        {
          choice: { provider: 'xai', model: null, voice: 'eve', tuning: { speed: 1.15 } },
          language: 'pt-BR',
        },
      ],
    ],
  )
})
