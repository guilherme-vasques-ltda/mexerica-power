import { beforeEach, expect, mock, test } from 'bun:test'
import { Hono } from 'hono'

import { useAgentDb } from '@/lib/test/doubles/agent-db'

import { createManualCompactionRoutes } from './routes'

import type { AgentConversation } from '@/lib/agent/db'

let found = true

useAgentDb({
  getReadableConversation: async (sessionId) =>
    (found ? { sessionId, userId: 'owner', teamId: 'team' } : null) as never,
})
beforeEach(() => {
  found = true
})

function request(agent = false, waitMs = 0) {
  const compact = mock(async () => {
    await new Promise((resolve) => setTimeout(resolve, waitMs))

    return 'compacted' as const
  })
  const app = new Hono<{ Variables: { userId: string } }>()

  app.use('*', async (c, next) => {
    c.set('userId', 'owner')
    await next()
  })
  app.route(
    '/',
    createManualCompactionRoutes<{ Variables: { userId: string } }>(
      { resolveTeam: async () => 'team', isAgent: () => agent },
      {
        targets: async (chat: AgentConversation) => [{ ...chat, title: 'Bot' }],
        compact,
        keepAliveMs: 5,
      },
    ),
  )
  app.onError((error, c) => {
    const { code, status } = error as unknown as { code: string; status: 400 }

    return c.json({ code }, status)
  })

  return { compact, answer: app.request('/conversations/s1/compact', { method: 'POST' }) }
}

test('answers what happened to each session, kept open while it runs', async () => {
  const { answer } = request(false, 30)
  const text = await (await answer).text()

  expect(text.startsWith(' ')).toBe(true)
  expect(JSON.parse(text)).toEqual({
    results: [{ sessionId: 's1', title: 'Bot', result: 'compacted' }],
  })
})

test('an agent is refused', async () => {
  const { answer, compact } = request(true)

  expect((await answer).status).toBe(403)
  expect(compact).not.toHaveBeenCalled()
})

test('a missing conversation is told apart from a server without the route', async () => {
  found = false
  const response = await request().answer

  expect(response.status).toBe(404)
  expect(await response.json()).toEqual({ code: 'conversation_not_found' })
})
