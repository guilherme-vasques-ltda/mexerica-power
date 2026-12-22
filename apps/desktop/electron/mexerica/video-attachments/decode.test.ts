import assert from 'node:assert/strict'
import { test } from 'node:test'

import { decodeVideo } from './decode.ts'

const jpeg = 'data:image/jpeg;base64,/9j/2Q=='
const source = { mime: 'video/webm', bytes: Buffer.from('clip') } as const

test('sampling keeps exactly the seek positions associated with the JPEG bytes', async () => {
  const result = await decodeVideo(
    source,
    'frames',
    {
      inspect: async () => 3,
      sample: async (at) => {
        assert.deepEqual(at, [500, 1500, 2500])

        return [jpeg, jpeg, jpeg]
      },
    },
    new AbortController().signal,
  )

  assert.equal(result.durationMs, 3000)
  assert.deepEqual(
    result.frames.map(({ atMs }) => atMs),
    [500, 1500, 2500],
  )
  assert.deepEqual(result.frames[0]?.bytes, Buffer.from([0xff, 0xd8, 0xff, 0xd9]))
})

test('both native and omitted modes validate decoding without producing derived images', async () => {
  for (const mode of ['native', 'omitted'] as const) {
    const decoder = { inspect: async () => 2, sample: async () => assert.fail('no frame reads') }
    const signal = new AbortController().signal

    assert.deepEqual(await decodeVideo(source, mode, decoder, signal), {
      durationMs: 2000,
      frames: [],
    })
    await assert.rejects(
      decodeVideo(source, mode, { ...decoder, inspect: async () => null }, signal),
      { code: 'invalid_media' },
    )
  }
})

test('a missing, non-JPEG or oversized frame does not result in any send', async () => {
  const signal = new AbortController().signal
  const frameSets = [
    [],
    ['data:image/png;base64,AAAA'],
    [`data:image/jpeg;base64,${'A'.repeat(400_000)}`],
  ]

  for (const sample of frameSets)
    await assert.rejects(
      decodeVideo(source, 'frames', { inspect: async () => 1, sample: async () => sample }, signal),
      { code: 'invalid_media' },
    )
})

test('canceling after inspection discards its result and never samples', async () => {
  const controller = new AbortController()

  await assert.rejects(
    decodeVideo(
      source,
      'frames',
      {
        inspect: async () => {
          controller.abort()

          return 3
        },
        sample: async () => assert.fail('cancelled'),
      },
      controller.signal,
    ),
    { name: 'AbortError' },
  )
})
