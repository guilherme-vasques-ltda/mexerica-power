import '@/routes/agent'

import { beforeEach, expect, test } from 'bun:test'
import { Hono } from 'hono'

import {
  buildPendingUserMessage,
  clearPendingUserMessages,
  enqueuePendingUserMessage,
} from '@/lib/agent/pending-messages'
import { listPendingUserMessages } from '@/lib/agent/pending-queue'
import { errorHandler } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useConversationComputer } from '@/lib/test/doubles/conversation-computer'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { requireAuth } from '@/middleware/auth'
import { agent } from '@/routes/agent/router'
import { agentRuns, createAgentRun, registerAgentRun } from '@/routes/agent/run-registry'

import { createMessageQueueRoutes, messageQueueCapabilities } from './message-queue-routes'
import { REORDER_MAX_BYTES, REORDER_MAX_ITEMS, reorderEntries, sentBy } from './message-queue-store'

import type { MessageQueueFlags } from './message-queue-routes'
import type { AgentConversation } from '@/lib/agent/db'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { UIMessage } from 'ai'

const OWNER = '64b5f1c2e4b0a1d2c3e4f5a6'
const TEAMMATE = '64b5f1c2e4b0a1d2c3e4f5a7'
const SESSION = 'session-mexerica-queue'
const conversation = { sessionId: SESSION, userId: OWNER, teamId: 'team' } as AgentConversation
let caller = OWNER
let flags: MessageQueueFlags = { queueFirst: true, reorder: true }
let waitsAllowed = false
let offlineSend = false

useDb({ db: () => ({ collection: () => ({ findOne: async () => null }) }) })
useIdentity({ authenticateToken: async () => ({ user: { id: caller } }) })
useAgentDb({ getReadableConversation: async () => conversation })
useConversationComputer({ canReplyIn: async () => true })

const routes = new Hono()
  .use('*', requireAuth)
  .route(
    '/agent',
    createMessageQueueRoutes(
      () => flags,
      () => waitsAllowed,
      () => offlineSend,
    ),
  )
  .onError(errorHandler)
const real = new Hono().route('/agent', agent).onError(errorHandler)

type App = { request: (path: string, init: RequestInit) => Response | Promise<Response> }

function call(path: string, method = 'GET', body?: unknown, app: App = routes) {
  return app.request(`/agent${path}`, {
    method,
    headers: { Authorization: 'Bearer test-token', 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}

function chat(id: string, text: string, sender = OWNER) {
  const message = { id, role: 'user', parts: [{ type: 'text', text }] } as UIMessage

  return {
    ...buildPendingUserMessage({ renderedText: text, source: 'app', actorUserId: sender }),
    id,
    chat: { streamId: `stream-${id}`, message, locale: 'pt-BR', localTools: false },
  } satisfies PendingUserMessage
}

async function park(...messages: PendingUserMessage[]) {
  for (const message of messages) await enqueuePendingUserMessage(OWNER, SESSION, message)
}

const ids = async () => (await listPendingUserMessages(OWNER, SESSION)).map((m) => m.id)

beforeEach(async () => {
  caller = OWNER
  flags = { queueFirst: true, reorder: true }
  waitsAllowed = false
  offlineSend = false
  await clearPendingUserMessages(OWNER, SESSION)
})

test('capabilities are additive and absent by default, so an old app sees nothing new', async () => {
  expect(messageQueueCapabilities({ queueFirst: false, reorder: false })).toEqual({})
  expect(messageQueueCapabilities({ queueFirst: true, reorder: false })).toEqual({
    queueFirst: true,
  })
  flags = { queueFirst: false, reorder: false }
  const paused = {
    computerWait: {
      version: 3,
      maxWaitSeconds: 86_400,
      cancel: true,
      prepareDraft: true,
      firstMessage: false,
      attachments: true,
      promote: false,
      offer: false,
    },
  }
  const path = '/mexerica-queue/capabilities'
  const defaultResponse = await call(path, 'GET', undefined, real)

  expect(defaultResponse.status).toBe(200)
  expect(await defaultResponse.json()).toHaveProperty('computerWait', paused.computerWait)
  expect(await (await call(path)).json()).toEqual(paused)

  waitsAllowed = true
  const released = await call(path)

  expect(released.headers.get('Cache-Control')).toBe('no-store')
  expect(await released.json()).toEqual({
    computerWait: { ...paused.computerWait, firstMessage: true, promote: true, offer: true },
  })

  waitsAllowed = false
  const pausedAgain = await call(path)

  expect(pausedAgain.headers.get('Cache-Control')).toBe('no-store')
  expect(await pausedAgain.json()).toEqual(paused)
})

test('keeping messages offline is on by default, and the server switch takes it away', async () => {
  const path = '/mexerica-queue/capabilities'
  const announced = { version: 1, resumeUploads: true }

  expect(await (await call(path, 'GET', undefined, real)).json()).toHaveProperty(
    'offlineSend',
    announced,
  )
  offlineSend = true
  expect(await (await call(path)).json()).toHaveProperty('offlineSend', announced)
  offlineSend = false
  expect(await (await call(path)).json()).not.toHaveProperty('offlineSend')
})

test('every route answers 404 while its flag is off, as an old server would', async () => {
  flags = { queueFirst: false, reorder: false }
  await park(chat('a', 'one'))

  expect(
    (await call(`/conversations/${SESSION}/mexerica-queue/order`, 'POST', { ids: ['a'] })).status,
  ).toBe(404)
  expect(await ids()).toEqual(['a'])
})

test('reordering moves only the sender’s own messages, in the places they hold', async () => {
  const theirs = chat('t', 'teammate', TEAMMATE)
  const entries = [chat('a', '1'), theirs, chat('b', '2'), chat('c', '3')].map((message) => ({
    message,
  }))
  const next = reorderEntries(entries, sentBy(OWNER, OWNER), ['c', 'a'])

  expect(next.map((entry) => entry.message.id)).toEqual(['c', 't', 'a', 'b'])

  await park(chat('a', '1'), theirs, chat('b', '2'))
  const response = await call(`/conversations/${SESSION}/mexerica-queue/order`, 'POST', {
    ids: ['b', 't', 'a'],
  })

  expect(await response.json()).toEqual({ ok: true, ids: ['b', 'a'] })
  expect(await ids()).toEqual(['b', 't', 'a'])
  caller = TEAMMATE
  await call(`/conversations/${SESSION}/mexerica-queue/order`, 'POST', { ids: ['a', 'b'] })
  expect(await ids()).toEqual(['b', 't', 'a'])
})

test('a message whose turn started keeps its place, and the ones after it can still move', async () => {
  const path = `/conversations/${SESSION}/mexerica-queue/order`
  const run = createAgentRun(OWNER, SESSION, 'stream-a')

  await park(chat('a', '1'), chat('b', '2'), chat('c', '3'))
  registerAgentRun(run)
  try {
    const refused = await call(path, 'POST', { ids: ['b', 'a', 'c'] })

    expect(refused.status).toBe(409)
    expect(await refused.json()).toMatchObject({ error: { code: 'queued_message_started' } })
    expect(await ids()).toEqual(['a', 'b', 'c'])

    expect(await (await call(path, 'POST', { ids: ['a', 'c', 'b'] })).json()).toEqual({
      ok: true,
      ids: ['a', 'c', 'b'],
    })
    // An app that no longer lists the started one leaves it out.
    expect(await (await call(path, 'POST', { ids: ['b', 'c'] })).json()).toEqual({
      ok: true,
      ids: ['a', 'b', 'c'],
    })
  } finally {
    agentRuns.delete(run.key)
  }
  expect((await call(path, 'POST', { ids: ['b', 'a', 'c'] })).status).toBe(200)
  expect(await ids()).toEqual(['b', 'a', 'c'])
})

test('a body that is not JSON is a 400 and changes nothing', async () => {
  await park(chat('a', 'one'), chat('b', 'two'))
  const bad = await routes.request(`/agent/conversations/${SESSION}/mexerica-queue/order`, {
    method: 'POST',
    headers: { Authorization: 'Bearer test-token', 'content-type': 'application/json' },
    body: '{"ids":',
  })

  expect(bad.status).toBe(400)
  expect(await ids()).toEqual(['a', 'b'])
})

test('a queue over the budget is refused with 413 and left untouched', async () => {
  await park(
    ...Array.from({ length: REORDER_MAX_ITEMS + 1 }, (_, index) => chat(`m${index}`, `${index}`)),
  )
  const before = await ids()
  const response = await call(`/conversations/${SESSION}/mexerica-queue/order`, 'POST', {
    ids: ['m1', 'm0'],
  })

  expect(response.status).toBe(413)
  expect(await ids()).toEqual(before)
})

test('a queue over the byte budget is refused even with few messages', async () => {
  const half = 'x'.repeat(REORDER_MAX_BYTES / 2 + 1)

  await park(chat('a', half), chat('b', half))
  const response = await call(`/conversations/${SESSION}/mexerica-queue/order`, 'POST', {
    ids: ['b', 'a'],
  })

  expect(response.status).toBe(413)
  expect(await ids()).toEqual(['a', 'b'])
})

test('reordering swaps queueSequence with slots so later promotion keeps the dragged order', async () => {
  await park({ ...chat('a', '1'), queueSequence: 1 }, { ...chat('b', '2'), queueSequence: 2 })
  const response = await call(`/conversations/${SESSION}/mexerica-queue/order`, 'POST', {
    ids: ['b', 'a'],
  })

  expect(response.status).toBe(200)
  const queue = await listPendingUserMessages(OWNER, SESSION)

  expect(queue.map((entry) => [entry.id, entry.queueSequence])).toEqual([
    ['b', 1],
    ['a', 2],
  ])
})
