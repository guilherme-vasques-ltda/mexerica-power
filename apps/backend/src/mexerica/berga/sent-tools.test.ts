import { expect, test } from 'bun:test'

import { holdAgain } from './sent-tools'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const ctx = {
  userId: 'actor',
  conversationOwnerUserId: 'owner',
  teamId: 'team',
  sessionId: 'task',
} as PreviewToolContext

test('a tool that reaches a service is checked for its owner before it runs; the others are not', async () => {
  const ran: string[] = []
  const asked: unknown[] = []
  const run = (name: string) => () => {
    ran.push(name)

    return Promise.resolve({ content: [] })
  }
  const names = [
    'slack_send',
    'whatsapp_reply',
    'channel_post',
    'send_message_to_thread',
    'report_task',
  ]
  const [module] = holdAgain(
    [
      {
        definitions: [],
        handlers: () => Object.fromEntries(names.map((name) => [name, run(name)])),
      },
    ],
    ctx,
    (who, tool) => {
      asked.push([who.userId, who.sessionId, tool])

      return Promise.resolve(tool === 'channel_post' ? undefined : 'Not done')
    },
  )
  const tools = module!.handlers(ctx)

  for (const name of names) await tools[name]!({})
  expect(ran).toEqual(['channel_post', 'send_message_to_thread', 'report_task'])
  expect(asked).toEqual(names.slice(0, 3).map((tool) => ['owner', 'task', tool]))
})
