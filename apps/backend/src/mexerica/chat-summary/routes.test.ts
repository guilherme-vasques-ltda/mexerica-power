// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, mock, test } from 'bun:test'

import { errorHandler } from '@/lib/errors'

import { createChatSummaryRoutes } from './routes'

import type { SummaryScope } from './service'
import type { ExcerptPostRevision, ExcerptRequest } from '../excerpt-question/service'

const scope = { userId: 'owner', teamId: 'team', sessionId: 'chat' }
const request = {
  directBotId: 'agent',
  messageId: 'post',
  excerpt: '30 days',
  question: 'How long?',
  locale: 'en',
}

function appFixture() {
  const directAvailable = mock((_scope: SummaryScope, bot: string, post?: ExcerptPostRevision) =>
    Promise.resolve(bot === request.directBotId && (!post || post.revision === 1234)),
  )
  const excerpt = mock((_scope: SummaryScope, _request: ExcerptRequest) =>
    Promise.resolve({ text: '30 days' }),
  )
  const app = createChatSummaryRoutes(
    async (c, next) => {
      c.set('userId', scope.userId)
      c.set('sessionId', 'signed-in')
      if (c.req.header('x-test-agent')) c.set('agentRun', {})
      if (c.req.header('x-test-cli')) c.set('cliToken', {})
      await next()
    },
    {
      summarize: () => Promise.resolve({ items: [], partial: false }),
      sources: () => Promise.resolve([]),
      excerpt,
      directAvailable,
    },
  )

  return { app: app.onError(errorHandler), directAvailable, excerpt }
}

test('the unscoped capability stays backward compatible and a scoped one checks the exact chat', async () => {
  const { app, directAvailable } = appFixture()
  const base = { version: 1, excerptQuestion: true }

  expect(await (await app.request('/')).json()).toEqual(base)
  expect(directAvailable).not.toHaveBeenCalled()
  const query = `/?teamId=${scope.teamId}&sessionId=${scope.sessionId}&directBotId=`

  expect((await app.request(query)).status).toBe(400)
  expect(await (await app.request(query + request.directBotId)).json()).toEqual({
    ...base,
    directExcerptQuestion: true,
  })
  expect(directAvailable).toHaveBeenCalledWith(scope, request.directBotId, undefined)
  expect(await (await app.request(`${query}other`)).json()).toEqual({
    ...base,
    directExcerptQuestion: false,
  })
})

test('the direct capability accepts a message and revision together for a fresh check', async () => {
  const { app, directAvailable } = appFixture()
  const query = `/?teamId=${scope.teamId}&sessionId=${scope.sessionId}&directBotId=${request.directBotId}`

  expect((await app.request(`${query}&messageId=post`)).status).toBe(400)
  expect((await app.request(`${query}&revision=1234`)).status).toBe(400)
  expect((await app.request(`${query}&messageId=post&revision=-1`)).status).toBe(400)
  expect(await (await app.request(`${query}&messageId=post&revision=1234`)).json()).toMatchObject({
    directExcerptQuestion: true,
  })
  expect(directAvailable).toHaveBeenCalledWith(scope, request.directBotId, {
    messageId: 'post',
    revision: 1234,
  })
  expect(await (await app.request(`${query}&messageId=post&revision=1233`)).json()).toMatchObject({
    directExcerptQuestion: false,
  })
})

test('only a signed-in person can send the optional expected Agent with an excerpt', async () => {
  const { app, excerpt } = appFixture()
  const { teamId, sessionId } = scope
  const ask = (body: unknown, additionalHeaders?: Record<string, string>) =>
    app.request('/excerpt-question', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...additionalHeaders },
      body: JSON.stringify(body),
    })
  const body = { teamId, sessionId, ...request }

  expect((await ask({ ...body, directBotId: '' })).status).toBe(400)
  expect((await ask({ ...body, userId: 'teammate' })).status).toBe(400)
  expect((await ask(body, { 'x-test-agent': 'yes' })).status).toBe(404)
  expect((await ask(body, { 'x-test-cli': 'yes' })).status).toBe(404)
  expect(excerpt).not.toHaveBeenCalled()
  expect(await (await ask(body)).json()).toEqual({ text: '30 days' })
  expect(excerpt).toHaveBeenCalledWith(scope, request, expect.any(AbortSignal))
  expect((await ask({ ...body, directBotId: undefined })).status).toBe(200)
})
