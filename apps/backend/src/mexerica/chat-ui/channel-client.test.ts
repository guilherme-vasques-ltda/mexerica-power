import { expect, mock, test } from 'bun:test'

import type { AgentConversation } from '@/lib/agent/db'

const direct = {
  sessionId: 'dm',
  kind: 'channel',
  userId: 'u1',
  agentSessionIds: ['bot'],
} as AgentConversation
let channel = direct
let saved: Record<string, unknown> = {}
const updateOne = mock((_query: unknown, update: { $set: Record<string, unknown> }) => {
  saved = update.$set

  return Promise.resolve({})
})

const database = await import('@/lib/agent/db/shared')

await mock.module('@/lib/agent/db/shared', () => ({
  ...database,
  agentMessages: () => ({ updateOne, findOne: () => Promise.resolve(saved) }),
  agentConversations: () => ({ findOne: () => Promise.resolve(channel) }),
}))

const { chatClient, stampChatClient, latestChatClient } = await import('./channel-client')

test('only the signed-in Desktop post gives a direct Bot chat its supported cards and charts', async () => {
  const client = chatClient({
    turnPause: true,
    uiCatalog: ['layout-plan@1', 'bad', 'task-board@1', 'task-board@1'],
    chartTypes: ['pie', 'bad', 'line'],
  })
  const post = { id: 'p1', chatClient: client }

  expect(chatClient(null)).toEqual({})
  await stampChatClient(direct, post)
  expect(updateOne).not.toHaveBeenCalled()
  await stampChatClient(direct, { ...post, signedIn: true })
  expect(await latestChatClient(['dm'])).toEqual({
    turnPauseClient: true,
    uiCatalog: ['task-board@1', 'layout-plan@1'],
    chartTypes: ['line', 'pie'],
  })
  expect(await latestChatClient(['dm', 'other'])).toEqual({})
  expect(await latestChatClient()).toEqual({})
  channel = { ...direct, group: true }
  expect(await latestChatClient(['dm'])).toEqual({ turnPauseClient: true })
  await stampChatClient(channel, { ...post, signedIn: true })
  expect(saved).toEqual({ turnPauseClient: true })
  saved = {}
  expect(await latestChatClient(['dm'])).toEqual({})
})
