import { afterAll, beforeEach, expect, mock, test } from 'bun:test'
import { Hono } from 'hono'

import { config } from '@/config'
import { useAgentDb } from '@/lib/test/doubles/agent-db'

import { askRenewal, renewalAgreed } from './agreement'
import { createManualCompactionRoutes } from './routes'

import type { AgentConversation } from '@/lib/agent/db'

const saved = config.auth.jwtSecret

Object.assign(config.auth, { jwtSecret: 'fixture' })
afterAll(() => {
  Object.assign(config.auth, { jwtSecret: saved })
})

let found = true

useAgentDb({
  getReadableConversation: async (sessionId) =>
    (found ? { ...bot, sessionId, teamId: 'team' } : null) as never,
})
beforeEach(() => {
  found = true
})

function request(
  agent = false,
  waitMs = 0,
  body?: string,
  result: 'compacted' | 'confirm' = 'compacted',
) {
  const targets = mock(
    async (chat: AgentConversation, _user: string, _only?: readonly string[]) => [
      { ...chat, title: 'Bot' },
    ],
  )
  const compact = mock(async (_target: AgentConversation, _agreement?: string) => {
    await new Promise((resolve) => setTimeout(resolve, waitMs))

    return result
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
        targets,
        compact,
        keepAliveMs: 5,
      },
    ),
  )
  app.onError((error, c) => {
    const { code, status } = error as unknown as { code: string; status: 400 }

    return c.json({ code }, status)
  })

  return {
    compact,
    targets,
    answer: app.request('/conversations/s1/compact', { method: 'POST', body }),
  }
}

test('answers what happened to each session, kept open while it runs', async () => {
  const { answer } = request(false, 30)
  const text = await (await answer).text()

  expect(text.startsWith(' ')).toBe(true)
  expect(JSON.parse(text)).toEqual({
    results: [{ sessionId: 's1', title: 'Bot', result: 'compacted' }],
  })
})

const bot = {
  sessionId: 's1',
  userId: 'owner',
  claudeCodePreview: { openabSessionId: 'inner', runtimeUrl: 'ws://runtime.invalid/acp' },
} as AgentConversation

test('only answers the server signed reach a session, each its own', async () => {
  for (const body of [undefined, '', '{}', 'null', '{"renew":true}', '{"renew":["s1",7]}', '[]']) {
    const { answer, compact, targets } = request(false, 0, body)

    await (await answer).text()
    expect(targets.mock.calls[0]?.[2]).toBeUndefined()
    expect(compact.mock.calls[0]?.[1]).toBeUndefined()
  }
  const yes = askRenewal(bot)
  const { answer, compact, targets } = request(false, 0, JSON.stringify({ renew: [yes, 7] }))

  await (await answer).text()
  expect(targets.mock.calls[0]?.[2]).toEqual(['s1'])
  expect(compact.mock.calls[0]?.[1]).toBe(yes)
})

test('what must be asked first comes with its answer, bound to the session', async () => {
  const { answer } = request(false, 0, undefined, 'confirm')
  const { results } = (await (await answer).json()) as { results: { renewal: string }[] }

  expect(results).toEqual([
    { sessionId: 's1', title: 'Bot', result: 'confirm', renewal: expect.any(String) } as never,
  ])
  expect(renewalAgreed(results[0]!.renewal, bot)).toBe(true)
  expect(renewalAgreed(results[0]!.renewal, { ...bot, userId: 'guest' })).toBe(false)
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
