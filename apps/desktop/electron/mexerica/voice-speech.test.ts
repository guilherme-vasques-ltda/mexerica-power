import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

const seen: { url: string; init: RequestInit }[] = []
const noop = () => undefined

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
    signedIn: async () => ({ token: 'fixture-session', api: 'https://example.test' }),
    accountSignal: () => new AbortController().signal,
    stillCurrent: noop,
  },
})

const { voiceChannels } = await import('./voice.ts')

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
        { botId: 'bot/b', text: 'fixture text' },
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
