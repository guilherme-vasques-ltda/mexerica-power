import { expect, test } from 'bun:test'

import { toolResult } from '@/lib/mcp/protocol'
import { AFTER_READ } from '@/mexerica/plugins/turn-guard'

import { spokenOverview, spokenOverviewResult } from './berga-call'
import { guardVoiceTurn } from './tool-guard'

import type { PreviewToolModule } from '@/lib/claude-code-preview/preview-tool-context'

const ctx = { sessionId: 'bot', userId: 'owner' }
/** An overview as the Berga's tool gives it, with made-up private text wherever there is room for it. */
const OVERVIEW = {
  bots: [
    { botId: 'SECRET-id', name: 'Mike', summary: 'SECRET summary', access: 'delegate' },
    { botId: 'b2', name: 'SECRET teammate Bot', access: 'group' },
  ],
  queues: [{ botId: 'SECRET-id', waiting: [{ title: 'SECRET queue' }] }],
  requests: [
    { id: 'SECRET-request', status: 'running', steps: [{ title: 'SECRET step' }] },
    { id: 'r2', status: 'done' },
    { id: 'r3', status: 'done' },
    { id: 'r4', status: 'SECRET free text as a status' },
  ],
  recent: [
    { sessionId: 'SECRET-session', title: 'SECRET title', status: 'running', botName: 'Mike' },
    { sessionId: 's2', title: 'SECRET title', status: 'attention', botName: 'Mike' },
    { sessionId: 's3', title: 'x', status: 'running', botName: 'SECRET teammate Bot' },
  ],
  more: true,
  brief: [{ text: 'SECRET private brief' }],
}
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

function guarded(
  held: () => Promise<boolean>,
  ownerChat = 'private',
  berga?: () => Promise<boolean>,
) {
  const calls: string[] = []
  const module = {
    definitions: [],
    handlers: () =>
      Object.fromEntries(
        names.map((name) => [
          name,
          () => {
            calls.push(name)

            return Promise.resolve(
              name === 'berga_overview' ? toolResult(OVERVIEW) : { content: [] },
            )
          },
        ]),
      ),
  } as unknown as PreviewToolModule
  const [only] = guardVoiceTurn([module], ctx, {
    held,
    ownerChat: async () => ownerChat,
    ...(berga ? { berga } : {}),
  })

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
      !Object.hasOwn(AFTER_READ, name) || name === 'channel_post',
    ])
  }
  expect(calls.toSorted((a, b) => a.localeCompare(b))).toEqual(
    Object.keys(AFTER_READ)
      .filter((name) => name !== 'channel_post')
      .toSorted((a, b) => a.localeCompare(b)),
  )
  // The one post it may make is the reply in its owner's private chat.
  expect((await handlers.channel_post!({ channelId: 'private' })).isError).toBeFalsy()
})

test('the Berga held by a call has one tool, its overview, and gets only names, counts and states of it', async () => {
  for (const berga of [
    () => Promise.resolve(true),
    // Not known whether this is the Berga: it is.
    () => Promise.reject(new Error('database unavailable')),
  ]) {
    const { calls, handlers } = guarded(async () => true, 'private', berga)

    for (const name of names) {
      const result = await handlers[name]!({ channelId: 'private' })

      expect([name, Boolean(result.isError)]).toEqual([name, name !== 'berga_overview'])
    }
    // Not one read of the list a Bot keeps runs, the reply in the private chat included.
    expect(calls).toEqual(['berga_overview'])
    const heard = await handlers.berga_overview!({})

    expect(heard.structuredContent).toEqual({
      bots: [{ name: 'Mike', work: { running: 1, attention: 1 } }],
      requests: { running: 1, done: 2 },
      more: true,
    })
    expect(JSON.stringify(heard)).not.toContain('SECRET')
  }
})

test('the Berga that is not held, and a Bot that is, are as before', async () => {
  const free = guarded(
    async () => false,
    'private',
    async () => true,
  )

  expect((await free.handlers.berga_overview!({})).structuredContent).toEqual(OVERVIEW)
  expect((await free.handlers.berga_delegate!({})).isError).toBeFalsy()
  const bot = guarded(
    async () => true,
    'private',
    async () => false,
  )

  expect((await bot.handlers.memory_get!({})).isError).toBeFalsy()
  expect((await bot.handlers.berga_overview!({})).isError).toBe(true)
})

test('an overview that failed, or is not an overview, tells a call nothing', async () => {
  expect(spokenOverview(null)).toEqual({ bots: [], requests: {}, more: false })
  expect(
    spokenOverview({ bots: 'SECRET', requests: [{ status: 'SECRET text' }], more: 'yes' }),
  ).toEqual({ bots: [], requests: {}, more: false })
  expect(
    spokenOverviewResult({ content: [{ type: 'text', text: 'SECRET' }], isError: true }),
  ).toEqual({
    content: [{ type: 'text', text: 'The overview could not be read now.' }],
    isError: true,
  })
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
