import assert from 'node:assert/strict'
import { test } from 'node:test'

import { exclusivePreview } from './preview-turn.ts'
import { readAloud, readingId } from './read-aloud.ts'

function fakeWindow() {
  const asked: string[] = []
  const stopped: string[] = []
  const broadcasts: string[] = []
  const otherWindows = new Set<() => void>()
  const pending: { reject: (error: Error) => void }[] = []

  Object.assign(globalThis, {
    window: {
      api: {
        mexericaSpeak: (request: string) => {
          asked.push(request)

          return new Promise((_resolve, reject) => pending.push({ reject }))
        },
        mexericaStopSpeaking: (request: string) => {
          stopped.push(request)
          pending.at(-1)?.reject(new Error('aborted'))

          return Promise.resolve()
        },
        mexericaReadingStarted: () => {
          broadcasts.push('started')

          return Promise.resolve()
        },
        onMexericaStopReading: (cb: () => void) => {
          otherWindows.add(cb)

          return () => otherWindows.delete(cb)
        },
      },
    },
  })

  return {
    asked,
    stopped,
    broadcasts,
    otherWindowReads: () => {
      for (const cb of otherWindows) cb()
    },
  }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

test('a preview that starts stops the reading, its pending audio and the other windows', async () => {
  const fake = fakeWindow()
  let previewStops = 0
  const turn = exclusivePreview(() => previewStops++)
  const reading = readAloud('reply', 'A long reply that is read with a paid voice.', 'openai')

  await tick()
  assert.equal(fake.asked.length, 1)
  previewStops = 0
  fake.broadcasts.length = 0
  turn.start()
  assert.equal(readingId(), null)
  assert.deepEqual(fake.stopped, fake.asked)
  await reading
  assert.deepEqual(fake.broadcasts, ['started'])
  assert.equal(previewStops, 0)
  turn.close()
})

test('a reading that starts here or in another window stops the preview', async () => {
  const fake = fakeWindow()
  let previewStops = 0
  const turn = exclusivePreview(() => previewStops++)
  const reading = readAloud('reply', 'Hello there.', 'openai')

  await tick()
  assert.equal(previewStops, 1)
  turn.start()
  await reading
  fake.otherWindowReads()
  assert.equal(previewStops, 2)
  turn.close()
  const later = readAloud('reply', 'Hello again.', 'openai')

  await tick()
  fake.otherWindowReads()
  assert.equal(previewStops, 2)
  turn.start()
  await later
})
