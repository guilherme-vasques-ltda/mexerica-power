import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mock, test } from 'node:test'

import { parseAtlasError } from '../../src/api/errors.ts'
import {
  VOICE_ANSWER_MAX_BYTES,
  VOICE_SPEECH_MAX_BYTES,
} from '../../src/mexerica/voice/contract.ts'

const seen: { url: string; init: RequestInit }[] = []
const noop = () => {}
const fetchOverHttp = globalThis.fetch
let api = 'https://example.test'
let transcribing: AbortSignal | undefined

mock.module('electron', { namedExports: { BrowserWindow: {} } })
mock.module('../atlas/voice.ts', { namedExports: { voiceTranscribe: noop } })
mock.module('./voice-transcription.ts', {
  namedExports: {
    dictationAccount: noop,
    transcribeAsNuphos: noop,
    transcribeOnServer: noop,
    transcribeWithProvider: (
      _account: string,
      _provider: string,
      _audio: unknown,
      _prompt: string,
      _reserve: unknown,
      signal?: AbortSignal,
    ) => {
      transcribing = signal

      return new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(signal.reason), { once: true })
      })
    },
  },
})
mock.module('../account-request.ts', {
  namedExports: {
    signedIn: async () => ({
      token: 'fixture-session',
      api,
      userId: 'fixture-user',
    }),
    accountSignal: () => new AbortController().signal,
    stillCurrent: noop,
  },
})

const { voiceChannels } = await import('./voice.ts')

function playbackRequests() {
  return [
    voiceChannels['mexerica:speak'](undefined, 'account', 'xai', 'Read this reply'),
    voiceChannels['mexerica:speakAsBot'](
      undefined,
      'agent',
      'team',
      'bot',
      'Read this reply',
      'revision',
    ),
  ]
}

function isAudioTooLarge(error: unknown) {
  // Electron's invoke wraps the main-process error into a message on the renderer side.
  assert.deepEqual(parseAtlasError(new Error(`Error invoking remote method: ${String(error)}`)), {
    code: 'voice_audio_too_large',
    message: 'The audio for this text was too large to play',
  })

  return true
}

for (const status of [502, 503]) {
  test(`speech IPC preserves the size code in a ${String(status)} response and drops its body text`, async () => {
    const routes: string[] = []

    globalThis.fetch = async (url) => {
      const { pathname, search } = new URL(String(url))

      routes.push(pathname + search)

      return Response.json(
        {
          error: { code: 'voice_audio_too_large', message: 'Untrusted provider output' },
        },
        { status },
      )
    }

    await Promise.all(playbackRequests().map((work) => assert.rejects(work, isAudioTooLarge)))
    assert.deepEqual(routes, ['/mexerica-voice/speech', '/mexerica-voice/speech?teamId=team'])
  })
}

test('interrupted HTTP audio bodies yield a local code and are never requested again', async (t) => {
  const previousFetch = globalThis.fetch
  let requests = 0
  const server = createServer((request, response) => {
    requests++
    request.resume()
    response.setHeader('Content-Type', 'audio/mpeg')
    response.write(Uint8Array.of(1), () => setImmediate(() => response.destroy()))
  })

  t.after(() => {
    api = 'https://example.test'
    globalThis.fetch = previousFetch

    return new Promise<void>((resolve) => server.close(() => resolve()))
  })
  globalThis.fetch = fetchOverHttp
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()

  assert.ok(address && typeof address === 'object')
  api = `http://127.0.0.1:${String(address.port)}`

  await Promise.all(
    playbackRequests().map((work) =>
      assert.rejects(work, (error: unknown) => {
        assert.deepEqual(
          parseAtlasError(new Error(`Error invoking remote method: ${String(error)}`)),
          {
            code: 'voice_audio_interrupted',
            message: 'The audio was interrupted',
          },
        )

        return true
      }),
    ),
  )
  assert.equal(requests, 2)
})

test('a failed request before audio headers keeps its transport error', async () => {
  const failed = new TypeError('fetch failed')

  globalThis.fetch = async () => {
    throw failed
  }
  await Promise.all(
    playbackRequests().map((work) => assert.rejects(work, (error) => error === failed)),
  )
})

test('an interrupted preview does not get the conversation reading code', async () => {
  const interrupted = new TypeError('terminated')

  globalThis.fetch = async () =>
    new Response(
      new ReadableStream({
        pull(controller) {
          controller.error(interrupted)
        },
      }),
      { headers: { 'Content-Type': 'audio/mpeg' } },
    )
  const preview = voiceChannels['mexerica:readVoicePreview'](
    undefined,
    'preview',
    { provider: 'xai', model: null, voice: 'eve' },
    'pt-BR',
  )

  await assert.rejects(preview, (error) => error === interrupted)
})

test('stopping while the audio body is arriving keeps the cancellation', async () => {
  let reading!: () => void
  const waitingForAudio = new Promise<void>((resolve) => {
    reading = resolve
  })

  globalThis.fetch = async (_url, init) =>
    new Response(
      new ReadableStream(
        {
          start(controller) {
            init?.signal?.addEventListener('abort', () =>
              controller.error(new Error('interrupted')),
            )
          },
          pull() {
            reading()
          },
        },
        { highWaterMark: 0 },
      ),
      { headers: { 'Content-Type': 'audio/mpeg' } },
    )
  const speech = voiceChannels['mexerica:speak'](undefined, 'streaming', 'xai', 'Reply')

  await waitingForAudio
  voiceChannels['mexerica:stopSpeaking'](undefined, 'streaming')
  await assert.rejects(speech, { name: 'AbortError' })
})

test('speech IPC caps error bodies and keeps a text validation failure distinct', async () => {
  const speak = () => voiceChannels['mexerica:speak'](undefined, 'account', 'xai', 'Reply')

  globalThis.fetch = async () =>
    Response.json(
      {
        error: { code: 'voice_text_invalid', message: 'Untrusted provider output' },
      },
      { status: 400 },
    )
  await assert.rejects(speak(), { message: 'HTTP 400' })

  globalThis.fetch = async () =>
    Response.json(
      {
        error: { code: 'voice_audio_too_large', message: 'Untrusted provider output' },
      },
      { status: 502, headers: { 'content-length': String(VOICE_ANSWER_MAX_BYTES + 1) } },
    )
  await assert.rejects(speak(), { message: 'HTTP 502' })
})

test('speech IPC rejects audio above the playback and preview limits before handing it back', async () => {
  globalThis.fetch = async (url) => {
    const preview = new URL(String(url)).pathname.endsWith('/preview')
    const limit = preview ? 2 * 1024 * 1024 : VOICE_SPEECH_MAX_BYTES

    return new Response(Uint8Array.of(1), {
      headers: { 'content-type': 'audio/wav', 'content-length': String(limit + 1) },
    })
  }
  const preview = voiceChannels['mexerica:readVoicePreview'](
    undefined,
    'preview',
    { provider: 'xai', model: null, voice: 'eve' },
    'pt-BR',
  )

  await Promise.all(
    [...playbackRequests(), preview].map((work) => assert.rejects(work, isAudioTooLarge)),
  )
})

test('discarding a personal dictation interrupts the request even without an opted-in reserve', async () => {
  const take = { filename: 'take.webm', bytes: new Uint8Array([1]) }
  const interrupted = voiceChannels['mexerica:transcribe'](
    undefined,
    'fixture-user@https://example.test',
    'xai',
    take,
    undefined,
    undefined,
    'dictation-request',
  )

  assert.ok(transcribing)
  voiceChannels['mexerica:stopSpeaking'](undefined, 'dictation-request')
  await assert.rejects(interrupted, { name: 'AbortError' })
})

for (const [kind, response] of [
  ['audio', () => new Response(Uint8Array.of(1), { headers: { 'content-type': 'audio/wav' } })],
  [
    'a size refusal',
    () => Response.json({ error: { code: 'voice_audio_too_large' } }, { status: 502 }),
  ],
] as const) {
  test(`stopping reading discards ${kind} after cancellation`, async () => {
    let finish!: (response: Response) => void
    let requested!: () => void
    const ready = new Promise<void>((resolve) => {
      requested = resolve
    })

    globalThis.fetch = () => {
      requested()

      return new Promise((resolve) => {
        finish = resolve
      })
    }
    const audio = voiceChannels['mexerica:speak'](undefined, 'late-reading', 'xai', 'Olá.')

    await ready
    voiceChannels['mexerica:stopSpeaking'](undefined, 'late-reading')
    finish(response())
    await assert.rejects(audio, { name: 'AbortError' })
  })
}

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

test('catalog reading and preview send the same selected model and voice without widening Bot choices', async () => {
  const requests: unknown[] = []
  const account = 'fixture-user@https://example.test'
  const choice = { provider: 'openrouter', model: 'qwen/fixture-tts', voice: 'Cherry' } as const

  globalThis.fetch = (_url, init) => {
    requests.push(JSON.parse(String(init?.body)))

    return Promise.resolve(
      new Response(Uint8Array.of(1), { headers: { 'content-type': 'audio/wav' } }),
    )
  }
  await voiceChannels['mexerica:speak'](
    undefined,
    'reading',
    choice.provider,
    'Olá.',
    choice,
    undefined,
    account,
    1,
  )
  await voiceChannels['mexerica:readModelPreview'](undefined, 'preview', choice, 'pt-BR', account)
  assert.throws(
    () => voiceChannels['mexerica:readVoicePreview'](undefined, 'bot-preview', choice, 'pt-BR'),
    /voice_choice_invalid/u,
  )
  assert.deepEqual(requests, [
    { ...choice, text: 'Olá.', catalogVersion: 1 },
    { catalogVersion: 1, choice, language: 'pt-BR' },
  ])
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
