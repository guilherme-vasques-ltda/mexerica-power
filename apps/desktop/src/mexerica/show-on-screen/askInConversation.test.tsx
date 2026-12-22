import assert from 'node:assert/strict'

import { test } from 'bun:test'

import { askInConversation } from './askInConversation.ts'

import type { ComposerSend } from '../../components/agent/panel/composerMentionChips.ts'

/** `posted` is what a chat reports later; undefined is a composer that never reports it. */
function composer(accepted: boolean | null, key = 'chat-1', posted?: boolean) {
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
          : (...[text, paths, , options]: Parameters<ComposerSend>) => {
              sent.push([text, paths])
              if (posted !== undefined) options?.confirm?.(Promise.resolve(posted))

              return Promise.resolve(accepted)
            },
      addToDraft: () => {
        state.drafts += 1
      },
    },
  }
}

test('sends the picture and the question on their own, leaving the typed draft', async () => {
  const c = composer(true, 'chat-1', true)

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

test('says it was sent only when the chat posted it, and keeps a failed one in the draft', async () => {
  const failed = composer(true, 'chat-1', false)

  assert.equal(await askInConversation('chat-1', '/fotos/a.png', 'E isto?', failed.api), 'draft')
  assert.equal(failed.state.drafts, 1)
  const silent = composer(true)

  assert.equal(await askInConversation('chat-1', '/fotos/a.png', 'E isto?', silent.api), 'handed')
  assert.equal(silent.state.drafts, 0)
})
