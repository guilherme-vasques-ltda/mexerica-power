import '@/routes/agent'

import { afterEach, beforeEach, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { config } from '@/config'
import {
  buildPendingUserMessage,
  clearPendingUserMessages,
  enqueuePendingUserMessage,
} from '@/lib/agent/pending-messages'
import { listPendingUserMessages } from '@/lib/agent/pending-queue'
import { errorHandler } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useConversationComputer } from '@/lib/test/doubles/conversation-computer'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useRunCancel } from '@/lib/test/doubles/run-cancel'
import { requireAuth } from '@/middleware/auth'
import { agent } from '@/routes/agent/router'

import { createMessageQueueRoutes, messageQueueCapabilities } from './message-queue-routes'
import { clearQueuePause, pauseHolds, queueHeldByPause } from './message-queue-pause'
import { editEntry, reorderEntries, sentBy, withText } from './message-queue-store'

import type { MessageQueueFlags } from './message-queue-routes'
import type { AgentConversation } from '@/lib/agent/db'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { UIMessage } from 'ai'

const OWNER = '64b5f1c2e4b0a1d2c3e4f5a6'
const TEAMMATE = '64b5f1c2e4b0a1d2c3e4f5a7'
const SESSION = 'session-mexerica-queue'
const conversation = { sessionId: SESSION, userId: OWNER, teamId: 'team' } as AgentConversation
const queue = { userId: OWNER, sessionId: SESSION }
let caller = OWNER
let flags: MessageQueueFlags = { queueFirst: true, reorder: true, edit: true }
const stopped: string[] = []

useIdentity({ authenticateToken: async () => ({ user: { id: caller } }) })
useAgentDb({ getReadableConversation: async () => conversation })
useConversationComputer({ canReplyIn: async () => true })
useRunCancel({
  stopConversationTurn: async (target) => {
    stopped.push(target.sessionId)

    return 'requested' as const
  },
})

const routes = new Hono()
  .use('*', requireAuth)
  .route(
    '/agent',
    createMessageQueueRoutes(() => flags),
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

function chat(id: string, text: string, sender = OWNER, extra: UIMessage['parts'] = []) {
  const message = { id, role: 'user', parts: [{ type: 'text', text }, ...extra] } as UIMessage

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
const previousQueueFirst = config.mexericaMessageQueue.queueFirst

beforeEach(async () => {
  caller = OWNER
  flags = { queueFirst: true, reorder: true, edit: true }
  stopped.length = 0
  config.mexericaMessageQueue.queueFirst = true
  await clearPendingUserMessages(OWNER, SESSION)
  await clearQueuePause(queue)
})

afterEach(() => {
  config.mexericaMessageQueue.queueFirst = previousQueueFirst
})

test('capabilities are additive and absent by default, so an old app sees nothing new', async () => {
  expect(messageQueueCapabilities({ queueFirst: false, reorder: false, edit: false })).toEqual({})
  expect(messageQueueCapabilities({ queueFirst: true, reorder: false, edit: true })).toEqual({
    queueFirst: true,
    queuePause: true,
    queueEdit: true,
  })
  flags = { queueFirst: false, reorder: false, edit: false }
  expect(await (await call('/mexerica-queue/capabilities')).json()).toEqual({})
  expect((await call('/mexerica-queue/capabilities', 'GET', undefined, real)).status).toBe(200)
})

test('every route answers 404 while its flag is off, as an old server would', async () => {
  flags = { queueFirst: false, reorder: false, edit: false }
  await park(chat('a', 'one'))

  expect((await call(`/conversations/${SESSION}/mexerica-queue/stop`, 'POST')).status).toBe(404)
  expect((await call(`/conversations/${SESSION}/mexerica-queue/resume`, 'POST')).status).toBe(404)
  expect(
    (await call(`/conversations/${SESSION}/mexerica-queue/order`, 'POST', { ids: ['a'] })).status,
  ).toBe(404)
  expect(
    (
      await call(`/conversations/${SESSION}/mexerica-queue/a`, 'PATCH', {
        text: 'x',
        expectedText: 'one',
      })
    ).status,
  ).toBe(404)
  expect(stopped).toEqual([])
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

test('an edit keeps attachments, needs the text its sender saw and is the sender’s alone', async () => {
  const file = { type: 'file', mediaType: 'image/png', url: 'data:,' } as UIMessage['parts'][number]
  const message = chat('a', 'old', OWNER, [file])

  expect(withText(message.chat.message, 'new').parts).toEqual([{ type: 'text', text: 'new' }, file])
  expect(editEntry(message, OWNER, OWNER, '', 'old')).toMatchObject({ ok: true })
  expect(editEntry(chat('b', 'only'), OWNER, OWNER, ' ', 'only')).toEqual({
    ok: false,
    reason: 'empty',
  })

  await park(message)
  const path = `/conversations/${SESSION}/mexerica-queue/a`

  expect((await call(path, 'PATCH', { text: 'x', expectedText: 'stale' })).status).toBe(409)
  caller = TEAMMATE
  expect((await call(path, 'PATCH', { text: 'x', expectedText: 'old' })).status).toBe(403)
  caller = OWNER
  const response = await call(path, 'PATCH', { text: 'new text', expectedText: 'old' })

  expect(await response.json()).toEqual({ ok: true, text: 'new text' })
  const [stored] = await listPendingUserMessages(OWNER, SESSION)

  expect(stored?.renderedText).toBe('new text')
  expect(stored?.chat?.message.parts).toEqual([{ type: 'text', text: 'new text' }, file])
  expect(
    (
      await call(`/conversations/${SESSION}/mexerica-queue/gone`, 'PATCH', {
        text: 'x',
        expectedText: 'y',
      })
    ).status,
  ).toBe(404)
})

test('Stop pauses what waits without dropping it; resume and a new send let it run', async () => {
  await park(chat('a', 'one'), chat('b', 'two'))
  const stop = await call(`/conversations/${SESSION}/mexerica-queue/stop`, 'POST')

  expect(await stop.json()).toEqual({ ok: true, status: 'requested', paused: true })
  expect(stopped).toEqual([SESSION])
  expect(await ids()).toEqual(['a', 'b'])
  expect(await queueHeldByPause(OWNER, SESSION)).toBe(true)
  const listed = (await (
    await call(`/conversations/${SESSION}/queue`, 'GET', undefined, real)
  ).json()) as {
    paused?: boolean
  }

  expect(listed.paused).toBe(true)

  // The flag off leaves the starter as it was: a stored pause holds nothing.
  config.mexericaMessageQueue.queueFirst = false
  expect(await queueHeldByPause(OWNER, SESSION)).toBe(false)
  config.mexericaMessageQueue.queueFirst = true

  const resumed = await call(`/conversations/${SESSION}/mexerica-queue/resume`, 'POST', {
    first: 'b',
  })

  expect(resumed.status).toBe(200)
  expect(await ids()).toEqual(['b', 'a'])
  expect(await queueHeldByPause(OWNER, SESSION)).toBe(false)
})

test('a pause lets go once a person sends again or its messages are gone', () => {
  const at = '2026-12-05T00:00:00.000Z'
  const before = { ...chat('a', 'one'), receivedAt: '2026-12-04T23:00:00.000Z' }
  const later = { ...chat('n', 'new'), receivedAt: '2026-12-05T00:01:00.000Z' }
  const wake = {
    ...buildPendingUserMessage({ renderedText: 'PR merged', source: 'agent.resource' }),
    receivedAt: '2026-12-05T00:02:00.000Z',
  }
  const pause = { at, ids: ['a'] }

  expect(pauseHolds(pause, [before])).toBe(true)
  expect(pauseHolds(pause, [before, wake])).toBe(true)
  expect(pauseHolds(pause, [before, later])).toBe(false)
  expect(pauseHolds(pause, [wake])).toBe(false)
  expect(pauseHolds(null, [before])).toBe(false)
})

test('Stop with nothing waiting stores no pause', async () => {
  const stop = await call(`/conversations/${SESSION}/mexerica-queue/stop`, 'POST')

  expect(await stop.json()).toEqual({ ok: true, status: 'requested', paused: false })
  await park(chat('a', 'one'))
  expect(await queueHeldByPause(OWNER, SESSION)).toBe(false)
})
