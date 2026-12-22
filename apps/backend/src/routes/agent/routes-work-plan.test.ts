import { expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'

import { createWorkPlanRoutes } from './routes-work-plan'

import type { AuthVariables } from '@/middleware/auth'
import type { WorkPlan } from '@/mexerica/work-plan/latest'

const plan: WorkPlan = {
  running: false,
  steps: [{ content: 'Ler o contrato', status: 'completed', callId: 'call-1' }],
  message: { id: 'a1', index: 4 },
}

/** ana owns the conversation, rui was given it, and eva has no access. */
function build(latest: WorkPlan | null = plan) {
  const asked: unknown[] = []
  const app = new Hono<{ Variables: AuthVariables }>()

  app.use('*', async (c, next) => {
    c.set('userId', c.req.header('x-user') ?? '')
    await next()
  })
  app.route(
    '/',
    createWorkPlanRoutes({
      resolveTeam: () => Promise.resolve('team-1'),
      readable: (sessionId, userId, teamId) =>
        Promise.resolve(
          teamId === 'team-1' && ['ana', 'rui'].includes(userId)
            ? { sessionId, userId: 'ana' }
            : null,
        ),
      latest: (chat) => {
        asked.push(chat)

        return Promise.resolve(latest)
      },
    }),
  )
  app.onError(errorHandler)

  return {
    asked,
    read: (user: string) =>
      app.request('/conversations/chat-1/work-plan', { headers: { 'x-user': user } }),
  }
}

test('whoever reads the conversation gets its list, uncached', async () => {
  const { read, asked } = build()

  for (const user of ['ana', 'rui']) {
    const res = await read(user)

    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.json()).toEqual({ plan })
  }
  expect(asked).toEqual([
    { sessionId: 'chat-1', userId: 'ana' },
    { sessionId: 'chat-1', userId: 'ana' },
  ])
})

test('someone without the conversation gets not found, and nothing is looked up', async () => {
  const { read, asked } = build()
  const res = await read('eva')

  expect(res.status).toBe(404)
  expect(await res.text()).not.toContain('Ler o contrato')
  expect(asked).toEqual([])
})

test('a conversation without a list answers null', async () => {
  expect(await (await build(null).read('ana')).json()).toEqual({ plan: null })
})
