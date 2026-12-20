import assert from 'node:assert/strict'
import { before, mock, test } from 'node:test'

import type { AgentConversation } from '../../api/agent-types.ts'
import type { ConversationLifecycleStatus } from './contract.ts'

const calls: { sessionId: string; change: unknown; teamId?: string }[] = []
let listOptions: Record<string, unknown> | undefined
const status: ConversationLifecycleStatus = {
  lifecycle: { settledAt: null, snoozedUntil: null, wokeReason: null },
  activeAutomations: { loops: 0, triggers: 0 },
}
let conversationLifecycleApi: typeof import('./api.ts').conversationLifecycleApi
let hasLifecycleField: typeof import('./api.ts').hasLifecycleField

before(async () => {
  mock.module('../../api.ts', {
    namedExports: {
      api: {
        agentSetConversationLifecycle: async (
          sessionId: string,
          change: unknown,
          teamId?: string,
        ) => {
          calls.push({ sessionId, change, teamId })

          return { lifecycle: status.lifecycle }
        },
        agentGetConversationLifecycle: async () => status,
        agentListConversations: async (_teamId: string, options?: Record<string, unknown>) => {
          listOptions = options

          return { conversations: [] as AgentConversation[], nextCursor: null, hasMore: false }
        },
      },
    },
  })
  ;({ conversationLifecycleApi, hasLifecycleField } = await import('./api.ts'))
})

test('the renderer lifecycle client forwards PUT/GET and the list filter to the bridge', async () => {
  await conversationLifecycleApi.set(
    'chat-1',
    { state: 'snoozed', until: '2026-12-21T12:00:00Z' },
    'team',
  )
  assert.deepEqual(calls, [
    {
      sessionId: 'chat-1',
      change: { state: 'snoozed', until: '2026-12-21T12:00:00Z' },
      teamId: 'team',
    },
  ])
  const read = await conversationLifecycleApi.get('chat-1', 'team')

  assert.deepEqual(read, status)
  await conversationLifecycleApi.list('team', { archived: 'exclude', lifecycle: 'settled' })
  assert.deepEqual(listOptions, { archived: 'exclude', lifecycle: 'settled' })
})

test('the lifecycle field in a row announces that the server supports the feature', () => {
  const row = { sessionId: 's' } as AgentConversation
  const withLifecycle = { ...row, lifecycle: status.lifecycle }

  assert.equal(hasLifecycleField([row]), false)
  assert.equal(hasLifecycleField([withLifecycle]), true)
  assert.equal(hasLifecycleField(undefined), false)
})
