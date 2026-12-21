import assert from 'node:assert/strict'
import { test } from 'node:test'

import { saveModelSelection, savedModelSelection } from './model-selection.ts'
import { readAloud, stopReading } from './read-aloud.ts'

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

test('a withdrawn saved voice can be stopped while reading locally', async () => {
  let cancelled = 0
  let utterance: { onend: (() => void) | null } | undefined
  let calls = 0

  Object.assign(globalThis, {
    SpeechSynthesisUtterance: class {
      onend: (() => void) | null = null
      onerror: (() => void) | null = null
    },
    window: {
      api: {
        mexericaSpeak: () => {
          calls++

          return Promise.reject(
            new Error(`__ATLAS_API_ERROR__${JSON.stringify({ message: 'x', code: 'not_found' })}`),
          )
        },
        mexericaReadingStarted: () => Promise.resolve(),
        onMexericaStopReading: () => () => {},
      },
      speechSynthesis: {
        getVoices: () => [{ lang: 'en-US', localService: true, default: true }],
        speak: (value: typeof utterance) => {
          utterance = value
        },
        cancel: () => {
          cancelled++
          utterance?.onend?.()
        },
      },
    },
  })
  const reading = readAloud('reply', 'A reply to read.', 'openai')

  await tick()
  assert.ok(utterance)
  stopReading()
  await reading
  assert.equal(cancelled, 1)
  assert.equal(calls, 1)
})

test('a saved model and voice reach playback, and a refusal does not play another voice', async () => {
  const account = 'person@https://example.test'
  const selected = { provider: 'vercel', model: 'vendor/fixture-tts', voice: 'Cedar' } as const
  const storage = new Map<string, string>()
  const browser = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
    removeItem: (key: string) => void storage.delete(key),
  }
  const requests: unknown[][] = []
  let played = 0
  let refused = false

  saveModelSelection(account, 'tts', selected, browser)
  assert.equal(savedModelSelection('another@https://example.test', 'tts', browser), null)
  const saved = savedModelSelection(account, 'tts', browser)

  assert.ok(saved)
  Object.assign(globalThis, {
    Audio: class {
      onended: (() => void) | null = null
      async play() {
        played++
        this.onended?.()
      }
    },
    window: {
      api: {
        mexericaSpeak: async (...args: unknown[]) => {
          requests.push(args.slice(1))
          if (refused)
            throw new Error(
              `__ATLAS_API_ERROR__${JSON.stringify({ message: '', code: 'not_found' })}`,
            )

          return { audio: new Uint8Array([1]), type: 'audio/wav' }
        },
        mexericaReadingStarted: async () => {},
        onMexericaStopReading: () => () => {},
      },
      speechSynthesis: {
        speak: () => assert.fail('the local voice must not play'),
      },
    },
  })
  const { provider, ...speech } = saved
  const play = () =>
    readAloud('reply', 'Olá.', provider, speech, undefined, undefined, { account, catalog: 'read' })

  await play()
  assert.equal(played, 1)
  assert.deepEqual(requests, [[provider, 'Olá.', speech, undefined, account, 1]])
  refused = true
  await assert.rejects(play(), /not_found/u)
  assert.equal(played, 1)

  refused = false
  const long = 'a'.repeat(2500)

  await readAloud(
    'long',
    long,
    'deepgram',
    { model: 'flux-tts', voice: 'flux-bianca-pt' },
    undefined,
    undefined,
    {
      account,
      catalog: 'read',
      maxChars: 2000,
    },
  )
  assert.equal(played, 3)
  assert.deepEqual(
    requests.slice(-2).map(([service, text]) => [service, String(text).length]),
    [
      ['deepgram', 2000],
      ['deepgram', 500],
    ],
  )
})
