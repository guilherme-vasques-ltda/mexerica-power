import assert from 'node:assert/strict'
import { test } from 'node:test'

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
        onMexericaStopReading: () => () => undefined,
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
