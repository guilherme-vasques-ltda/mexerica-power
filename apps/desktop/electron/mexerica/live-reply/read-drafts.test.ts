import assert from 'node:assert/strict'
import { test } from 'node:test'

import { readPostDrafts } from './read-drafts.ts'

import type { PostDraftEvent } from '../../../shared/mexerica/post-draft.ts'

const events =
  ': atlas-heartbeat\n\n' +
  'data: {"type":"text-delta","delta":"{\\"type\\":\\"post-draft\\"}"}\n\n' +
  'data: {"type":"post-draft","id":"a","channelId":"chat","from":0,"text":"Olá 😀\\n"}\n\n' +
  'data: {"type":"post-draft","id":"a","channelId":"chat","end":"posted"}\n\n'

test('drafts are read from a turn’s stream alone, however it is cut into pieces', async () => {
  const bytes = new TextEncoder().encode(events)

  for (let size = 1; size <= bytes.length; size += 1) {
    const seen: PostDraftEvent[] = []
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let from = 0; from < bytes.length; from += size)
          controller.enqueue(bytes.slice(from, from + size))
        controller.close()
      },
    })

    assert.equal(await readPostDrafts(body, 's', (event) => seen.push(event)), true)
    assert.deepEqual(seen, [
      { type: 'post-draft', streamId: 's', id: 'a', channelId: 'chat', from: 0, text: 'Olá 😀\n' },
      { type: 'post-draft', streamId: 's', id: 'a', channelId: 'chat', end: 'posted' },
    ])
  }
})

test('a cut connection is told apart from the end, and a stop is a stop', async () => {
  const failing = (error: Error) =>
    new ReadableStream<Uint8Array>({ pull: (controller) => controller.error(error) })
  const stop = Object.assign(new Error('stopped'), { name: 'AbortError' })

  assert.equal(await readPostDrafts(failing(new Error('reset')), 's', () => {}), false)
  await assert.rejects(
    readPostDrafts(failing(stop), 's', () => {}),
    stop,
  )
})
