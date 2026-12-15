import { expect, test } from 'bun:test'

import { AFTER_READ } from '@/mexerica/plugins/turn-guard'

import { guardVoiceTurn } from './tool-guard'

import type { PreviewToolModule } from '@/lib/claude-code-preview/preview-tool-context'

const ctx = { sessionId: 'bot', userId: 'owner' }
// The read list, a few of the server's tools that act, and one nobody has written yet.
const names = [
  ...Object.keys(AFTER_READ),
  'create_thread',
  'create_bot',
  'message_thread',
  'update_thread',
  'memory_save',
  'trigger_create',
  'berga_delegate',
  'a_tool_added_later',
  'berga_overview',
]

function guarded(held: () => Promise<boolean>, ownerChat = 'private') {
  const calls: string[] = []
  const module = {
    definitions: [],
    handlers: () =>
      Object.fromEntries(
        names.map((name) => [
          name,
          () => {
            calls.push(name)

            return Promise.resolve({ content: [] })
          },
        ]),
      ),
  } as unknown as PreviewToolModule
  const [only] = guardVoiceTurn([module], ctx, { held, ownerChat: async () => ownerChat })

  return { calls, handlers: only!.handlers(ctx as never) }
}

test('a conversation that is not held uses every tool as before', async () => {
  const { calls, handlers } = guarded(async () => false)

  for (const name of names) expect((await handlers[name]!({})).isError).toBeFalsy()
  expect(calls).toEqual(names)
})

test('a held conversation only reads and answers its owner: every other tool is refused, one added later included', async () => {
  const { calls, handlers } = guarded(async () => true)

  for (const name of names) {
    const result = await handlers[name]!({ channelId: 'group' })

    expect([name, Boolean(result.isError)]).toEqual([
      name,
      (!Object.hasOwn(AFTER_READ, name) && name !== 'berga_overview') || name === 'channel_post',
    ])
  }
  // The Berga's overview is a read too: what it is asked for in a call.
  expect(calls.toSorted((a, b) => a.localeCompare(b))).toEqual(
    [...Object.keys(AFTER_READ), 'berga_overview']
      .filter((name) => name !== 'channel_post')
      .toSorted((a, b) => a.localeCompare(b)),
  )
  // The one post it may make is the reply in its owner's private chat.
  expect((await handlers.channel_post!({ channelId: 'private' })).isError).toBeFalsy()
})

test('when it cannot be told whether the conversation is held, it is: nothing that acts runs', async () => {
  const { calls, handlers } = guarded(() => Promise.reject(new Error('database unavailable')))

  expect((await handlers.create_thread!({})).isError).toBe(true)
  expect((await handlers.a_tool_added_later!({})).isError).toBe(true)
  expect((await handlers.memory_get!({})).isError).toBeFalsy()
  expect(calls).toEqual(['memory_get'])
})

test("the owner's private chat that cannot be found is no chat: the post is refused", async () => {
  const module = {
    definitions: [],
    handlers: () => ({ channel_post: () => Promise.resolve({ content: [] }) }),
  } as unknown as PreviewToolModule
  const [only] = guardVoiceTurn([module], ctx, {
    held: async () => true,
    ownerChat: () => Promise.reject(new Error('database unavailable')),
  })

  expect((await only!.handlers(ctx as never).channel_post!({ channelId: 'private' })).isError).toBe(
    true,
  )
})
