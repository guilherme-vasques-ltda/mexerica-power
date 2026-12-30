// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'
import { Hono } from 'hono'

import '@/routes/agent'
import { PERSONAL_RECALL_UNAVAILABLE } from '@/lib/agent/memory-slots/recall-notice'
import { useAgentDb } from '@/lib/test/doubles/agent-db'

import type { AdminVars } from './auth'

const text = { type: 'text', text: 'The report is ready.' }
const date = new Date('2026-01-01')
const reply = {
  messageId: 'reply',
  role: 'assistant',
  parts: [PERSONAL_RECALL_UNAVAILABLE, text],
  createdAt: date,
  updatedAt: date,
}

useAgentDb({
  getAdminConversationWithMessages: async () => ({
    conversation: { sessionId: 'conversation', userId: 'owner' },
    messages: [reply],
  }),
})

const { registerAdminAgentRoutes } = await import('./agent')
const app = new Hono<{ Variables: AdminVars }>()

registerAdminAgentRoutes(app)

test('admin conversation detail keeps the reply and withholds the owner’s personal recall notice', async () => {
  const response = await app.request('/agent/conversations/conversation')

  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({
    messages: [
      {
        id: 'reply',
        role: 'assistant',
        parts: [text],
        createdAt: date.toISOString(),
        updatedAt: date.toISOString(),
      },
    ],
  })
  expect(reply.parts).toEqual([PERSONAL_RECALL_UNAVAILABLE, text])
})
