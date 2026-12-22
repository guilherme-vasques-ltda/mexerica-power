import assert from 'node:assert/strict'

import { test } from 'bun:test'

import { askInConversation } from './askInConversation.ts'

function composer(accepted: boolean | null, key = 'chat-1') {
  const sent: unknown[][] = []
  const state = { drafts: 0 }

  return {
    sent,
    state,
    api: {
      destination: () => ({ key, label: 'Bot' }),
      send:
        accepted === null
          ? null
          : (...args: unknown[]) => {
              sent.push(args)

              return Promise.resolve(accepted)
            },
      addToDraft: () => {
        state.drafts += 1
      },
    },
  }
}

test('sends the picture and the question on their own, leaving the typed draft', async () => {
  const c = composer(true)

  assert.equal(await askInConversation('chat-1', '/fotos/a.png', 'E isto?', c.api), 'sent')
  assert.deepEqual(c.sent, [['E isto?', ['/fotos/a.png']]])
  assert.equal(c.state.drafts, 0)
})

test('another conversation on screen gets nothing', async () => {
  const c = composer(true, 'chat-2')

  assert.equal(await askInConversation('chat-1', '/fotos/a.png', 'E isto?', c.api), 'moved')
  assert.equal(c.sent.length, 0)
  assert.equal(c.state.drafts, 0)
})

test('a blocked or refused send, or a key in the question, waits in the draft', async () => {
  const key = ['sk', 'proj', 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6'].join('-')

  for (const [accepted, text, sends] of [
    [null, 'E isto?', 0],
    [false, 'E isto?', 1],
    [true, key, 0],
  ] as const) {
    const c = composer(accepted)

    assert.equal(await askInConversation('chat-1', '/fotos/a.png', text, c.api), 'draft')
    assert.equal(c.sent.length, sends)
    assert.equal(c.state.drafts, 1)
  }
})
