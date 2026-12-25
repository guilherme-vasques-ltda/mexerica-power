import { expect, test } from 'bun:test'

import { useDb } from '@/lib/test/doubles/db'
import { portabilityDb } from '@/lib/test/runtime-portability-db'

import { chatClient, latestChatClient, stampChatClient } from './channel-client'

import type { AgentConversation } from '@/lib/agent/db'

const memory = portabilityDb()

useDb({ db: () => memory })

test('only the signed-in Desktop post gives a direct Bot chat its supported cards and charts', async () => {
  const direct = {
    sessionId: 'dm',
    kind: 'channel',
    userId: 'u1',
    agentSessionIds: ['bot'],
  } as AgentConversation
  const client = chatClient({
    turnPause: true,
    uiCatalog: ['layout-plan@1', 'bad', 'task-board@1', 'task-board@1'],
    chartTypes: ['pie', 'bad', 'line'],
  })
  const post = { id: 'p1', chatClient: client }
  const message = {
    sessionId: direct.sessionId,
    userId: direct.userId,
    messageId: post.id,
    metadata: { sender: { type: 'user' } },
    index: 1,
  }
  const messages = memory.rows('agent_messages')

  memory.rows('agent_conversations').push(direct)
  messages.push({ ...message })
  expect(chatClient(null)).toEqual({})
  await stampChatClient(direct, post)
  expect(await latestChatClient(['dm'])).toEqual({})
  await stampChatClient(direct, { ...post, signedIn: true })
  expect(await latestChatClient(['dm'])).toEqual({
    turnPauseClient: true,
    uiCatalog: ['task-board@1', 'layout-plan@1'],
    chartTypes: ['line', 'pie'],
  })
  expect(await latestChatClient(['dm', 'other'])).toEqual({})
  expect(await latestChatClient()).toEqual({})
  direct.group = true
  expect(await latestChatClient(['dm'])).toEqual({ turnPauseClient: true })
  messages[0] = { ...message, messageId: 'p2' }
  await stampChatClient(direct, { ...post, id: 'p2', signedIn: true })
  expect(messages[0]).toHaveProperty('turnPauseClient', true)
  expect(messages[0]).not.toHaveProperty('uiCatalog')
  messages[0] = { ...message, messageId: 'p3' }
  expect(await latestChatClient(['dm'])).toEqual({})
})
