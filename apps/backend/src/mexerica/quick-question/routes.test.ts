import { expect, mock, test } from 'bun:test'
import { Hono } from 'hono'

import { AppError } from '@/lib/errors'

import { createQuickQuestionRoutes } from './routes'

type Caller = { sessionId?: string; agentRun?: unknown; cliToken?: unknown }

const body = {
  teamId: 'team',
  id: '0b6f4f7e-2f7a-4c55-9b4e-3f9f8c9d1a10',
  runtimeId: 'mine',
  question: 'Why?',
  locale: 'en',
  search: false,
}

function app(caller: Caller) {
  const deps = {
    offer: mock(() => Promise.resolve({ version: 1 as const } as never)),
    answer: mock(() => Promise.resolve({ version: 1 as const } as never)),
    more: mock(() => Promise.resolve({ version: 1 as const } as never)),
  }
  const routes = createQuickQuestionRoutes<{ Variables: Caller & { userId: string } }>(
    async (c, next) => {
      c.set('userId', 'person')
      for (const [key, value] of Object.entries(caller)) c.set(key as keyof Caller, value as never)
      await next()
    },
    deps,
  )
  const server = new Hono().route('/q', routes)

  server.onError((error, c) =>
    c.json({}, error instanceof AppError ? error.status : (500 as const)),
  )

  return { deps, server }
}

const post = (server: Hono, sent: unknown) =>
  server.request('/q', { method: 'POST', body: JSON.stringify(sent) })

test('a person’s own session may ask, and nothing is cached', async () => {
  const { server, deps } = app({ sessionId: 'session' })
  const offered = await server.request('/q?teamId=team')
  const answered = await post(server, body)

  expect([offered.status, answered.status]).toEqual([200, 200])
  expect(answered.headers.get('Cache-Control')).toBe('private, no-store')
  expect(deps.offer).toHaveBeenCalledWith({ userId: 'person', teamId: 'team' })
  expect(deps.answer).toHaveBeenCalledWith('person', body, expect.any(AbortSignal))
})

test('an Agent’s token, a command line token or no session get 404', async () => {
  for (const caller of [
    { sessionId: 'session', agentRun: {} },
    { sessionId: 'session', cliToken: {} },
    {},
  ]) {
    const { server, deps } = app(caller)

    expect((await server.request('/q?teamId=team')).status).toBe(404)
    expect((await post(server, body)).status).toBe(404)
    expect(deps.offer).not.toHaveBeenCalled()
    expect(deps.answer).not.toHaveBeenCalled()
  }
})

const rest = {
  teamId: 'team',
  id: body.id,
  url: 'https://news.example.com/a',
  continuation: `${body.id}:1`,
}
const more = (server: Hono, sent: unknown) =>
  server.request('/q/continue', { method: 'POST', body: JSON.stringify(sent) })

test('the rest of a page is asked behind the same lock', async () => {
  const own = app({ sessionId: 'session' })
  const answered = await more(own.server, rest)

  expect(answered.status).toBe(200)
  expect(answered.headers.get('Cache-Control')).toBe('private, no-store')
  expect(own.deps.more).toHaveBeenCalledWith('person', rest)
  expect((await more(own.server, { ...rest, continuation: 'other' })).status).toBe(400)
  expect((await more(own.server, { ...rest, calls: 9 })).status).toBe(400)
  expect(own.deps.more).toHaveBeenCalledTimes(1)

  for (const caller of [
    { sessionId: 'session', agentRun: {} },
    { sessionId: 'session', cliToken: {} },
    {},
  ]) {
    const { server, deps } = app(caller)

    expect((await more(server, rest)).status).toBe(404)
    expect(deps.more).not.toHaveBeenCalled()
  }
})

test('a malformed request is refused before anything runs', async () => {
  const { server, deps } = app({ sessionId: 'session' })

  expect((await server.request('/q')).status).toBe(400)
  for (const wrong of [
    { ...body, id: 'not-a-uuid' },
    { ...body, question: ' ' },
    { ...body, question: 'x'.repeat(2001) },
    { ...body, calls: 9 },
  ])
    expect((await post(server, wrong)).status).toBe(400)
  expect(deps.answer).not.toHaveBeenCalled()
})
