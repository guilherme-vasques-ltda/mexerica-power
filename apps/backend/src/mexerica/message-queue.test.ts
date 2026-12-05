import '@/routes/agent'

import { beforeEach, expect, test } from 'bun:test'
import { Hono } from 'hono'

import {
  buildPendingUserMessage,
  clearPendingUserMessages,
  enqueuePendingUserMessage,
} from '@/lib/agent/pending-messages'
import {
  listPendingUserMessages,
  requeuePendingAtHead,
  takePendingUserMessages,
} from '@/lib/agent/pending-queue'
import { errorHandler } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useConversationComputer } from '@/lib/test/doubles/conversation-computer'
import { useIdentity } from '@/lib/test/doubles/identity'
import { requireAuth } from '@/middleware/auth'
import { agent } from '@/routes/agent/router'

import { createMessageQueueRoutes, messageQueueCapabilities } from './message-queue-routes'
import { editEntry, reorderEntries, sentBy, withText } from './message-queue-store'

import type { MessageQueueFlags } from './message-queue-routes'
import type { AgentConversation } from '@/lib/agent/db'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { UIMessage } from 'ai'

const OWNER = '64b5f1c2e4b0a1d2c3e4f5a6'
const TEAMMATE = '64b5f1c2e4b0a1d2c3e4f5a7'
const SESSION = 'session-mexerica-queue'
const conversation = { sessionId: SESSION, userId: OWNER, teamId: 'team' } as AgentConversation
let caller = OWNER
let flags: MessageQueueFlags = { queueFirst: true, reorder: true, edit: true }

useIdentity({ authenticateToken: async () => ({ user: { id: caller } }) })
useAgentDb({ getReadableConversation: async () => conversation })
useConversationComputer({ canReplyIn: async () => true })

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
const queueRoute = (id: string) => `/conversations/${SESSION}/mexerica-queue/${id}`

beforeEach(async () => {
  caller = OWNER
  flags = { queueFirst: true, reorder: true, edit: true }
  await clearPendingUserMessages(OWNER, SESSION)
})

test('capabilities are additive and absent by default, so an old app sees nothing new', async () => {
  expect(messageQueueCapabilities({ queueFirst: false, reorder: false, edit: false })).toEqual({})
  expect(messageQueueCapabilities({ queueFirst: true, reorder: false, edit: true })).toEqual({
    queueFirst: true,
    queueEdit: true,
  })
  flags = { queueFirst: false, reorder: false, edit: false }
  expect(await (await call('/mexerica-queue/capabilities')).json()).toEqual({})
  expect((await call('/mexerica-queue/capabilities', 'GET', undefined, real)).status).toBe(200)
})

test('every route answers 404 while its flag is off, as an old server would', async () => {
  flags = { queueFirst: false, reorder: false, edit: false }
  await park(chat('a', 'one'))

  expect(
    (await call(`/conversations/${SESSION}/mexerica-queue/order`, 'POST', { ids: ['a'] })).status,
  ).toBe(404)
  expect((await call(queueRoute('a'), 'PATCH', { text: 'x' })).status).toBe(404)
  expect((await call(queueRoute('a'))).status).toBe(404)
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

test('an edit keeps attachments and place, takes a new id and is the sender’s alone', async () => {
  const file = { type: 'file', mediaType: 'image/png', url: 'data:,' } as UIMessage['parts'][number]
  const message = chat('a', 'old', OWNER, [file])

  expect(withText(message.chat.message, 'new').parts).toEqual([{ type: 'text', text: 'new' }, file])
  expect(editEntry(message, OWNER, OWNER, '')).toMatchObject({ ok: true })
  expect(editEntry(chat('b', 'only'), OWNER, OWNER, ' ')).toEqual({ ok: false, reason: 'empty' })

  await park(chat('z', 'before'), message, chat('c', 'after'))
  expect((await call(queueRoute('a'), 'PATCH', { text: 'x', expectedText: 'stale' })).status).toBe(
    409,
  )
  caller = TEAMMATE
  expect((await call(queueRoute('a'), 'PATCH', { text: 'x' })).status).toBe(403)
  caller = OWNER
  const response = await call(queueRoute('a'), 'PATCH', { text: 'new text' })
  const answer = (await response.json()) as { ok: boolean; id: string; text: string }

  expect(answer).toMatchObject({ ok: true, text: 'new text' })
  expect(answer.id).not.toBe('a')
  expect(await ids()).toEqual(['z', answer.id, 'c'])
  const stored = (await listPendingUserMessages(OWNER, SESSION))[1]

  expect(stored?.renderedText).toBe('new text')
  expect(stored?.chat?.message.id).toBe(answer.id)
  expect(stored?.chat?.streamId).not.toBe('stream-a')
  expect(stored?.chat?.message.parts).toEqual([{ type: 'text', text: 'new text' }, file])

  // The old id is the old version: an edit from a view that still shows it changes nothing.
  expect((await call(queueRoute('a'), 'PATCH', { text: 'again' })).status).toBe(404)
  expect((await listPendingUserMessages(OWNER, SESSION))[1]?.renderedText).toBe('new text')
})

test('a copy a starter took before an edit is not put back over it', async () => {
  await park(chat('a', 'one'), chat('b', 'two'))
  const [copy] = await listPendingUserMessages(OWNER, SESSION)

  if (!copy) throw new Error('nothing queued')
  const edited = (await (await call(queueRoute('a'), 'PATCH', { text: 'edited' })).json()) as {
    id: string
  }

  // Its agent starting finds the copy gone, so that turn stops as for a message taken back.
  expect(await takePendingUserMessages(OWNER, SESSION, [copy])).toEqual([])
  // A refused try puts back the message it still saw waiting, only where it still waits.
  await requeuePendingAtHead(OWNER, SESSION, [copy], true)
  expect(await ids()).toEqual([edited.id, 'b'])
  expect((await listPendingUserMessages(OWNER, SESSION))[0]?.renderedText).toBe('edited')
})

test('a long message is edited from its full text, and a body that is not JSON is a 400', async () => {
  const long = 'x'.repeat(5_000)

  await park(chat('a', long))
  const listed = JSON.stringify(
    await (await call(`/conversations/${SESSION}/queue`, 'GET', undefined, real)).json(),
  )

  expect(listed.includes(long)).toBe(false)
  expect(await (await call(queueRoute('a'))).json()).toEqual({ id: 'a', text: long })
  caller = TEAMMATE
  expect((await call(queueRoute('a'))).status).toBe(403)
  caller = OWNER
  expect((await call(queueRoute('a'), 'PATCH', { text: 'short', expectedText: long })).status).toBe(
    200,
  )

  const bad = await routes.request(`/agent/conversations/${SESSION}/mexerica-queue/order`, {
    method: 'POST',
    headers: { Authorization: 'Bearer test-token', 'content-type': 'application/json' },
    body: '{"ids":',
  })

  expect(bad.status).toBe(400)
})
