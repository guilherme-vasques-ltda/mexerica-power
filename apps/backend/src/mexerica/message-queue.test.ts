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
import {
  clearQueuePause,
  holdQueueForStart,
  pauseHolds,
  queueHeldByPause,
  releaseQueuedLaunch,
} from './message-queue-pause'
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
let sessionHeld = false
let onCancel: ((count: number) => void) | undefined
const cancels: string[] = []

useIdentity({ authenticateToken: async () => ({ user: { id: caller } }) })
useAgentDb({ getReadableConversation: async () => conversation })
useConversationComputer({ canReplyIn: async () => true })
useRunCancel({
  stopConversationTurn: async (target) => {
    stopped.push(target.sessionId)

    return 'requested' as const
  },
  cancelSessionRun: async (_userId, sessionId) => {
    cancels.push(sessionId)
    onCancel?.(cancels.length)

    return true
  },
})

const routes = new Hono()
  .use('*', requireAuth)
  .route(
    '/agent',
    createMessageQueueRoutes(
      () => flags,
      async () => (sessionHeld ? null : () => undefined),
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
  cancels.length = 0
  onCancel = undefined
  sessionHeld = false
  config.mexericaMessageQueue.queueFirst = true
  await clearPendingUserMessages(OWNER, SESSION)
  await clearQueuePause(queue)
  for (const id of ['a', 'b', 'c']) await releaseQueuedLaunch(queue, id)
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
  const before = chat('a', 'one')
  const later = { ...chat('n', 'new'), receivedAt: at }
  const putBack = { ...chat('s', 'steered'), receivedAt: at }
  const wake = buildPendingUserMessage({ renderedText: 'PR merged', source: 'agent.resource' })
  const pause = { at, ids: ['a'] }

  expect(pauseHolds(pause, [before])).toBe(true)
  expect(pauseHolds(pause, [before, wake])).toBe(true)
  // A message a stopped turn put back goes to the front: it is not a new send, whatever its clock.
  expect(pauseHolds(pause, [putBack, before])).toBe(true)
  // A send after the pause joins the end, even in the same millisecond or from a slow clock.
  expect(pauseHolds(pause, [before, later])).toBe(false)
  expect(pauseHolds(pause, [wake])).toBe(false)
  expect(pauseHolds(null, [before])).toBe(false)
})

test('a start holds the head as it was read, and a paused queue starts nothing', async () => {
  await park(chat('a', 'one'), chat('b', 'two'))
  const path = `/conversations/${SESSION}/mexerica-queue/a`
  let released = 0
  const release = () => {
    released++
  }

  // An edit before the start is what runs.
  await call(path, 'PATCH', { text: 'edited', expectedText: 'one' })
  const hold = await holdQueueForStart(OWNER, SESSION, release)

  expect(hold).not.toBeNull()
  expect((await listPendingUserMessages(OWNER, SESSION))[0]?.renderedText).toBe('edited')

  // While the session is claimed for it, the head can no longer be edited or moved.
  const late = await call(path, 'PATCH', { text: 'too late', expectedText: 'edited' })

  expect(late.status).toBe(409)
  expect(JSON.stringify(await late.json())).toContain('queue_message_started')
  const order = await call(`/conversations/${SESSION}/mexerica-queue/order`, 'POST', {
    ids: ['b', 'a'],
  })

  expect(await order.json()).toEqual({ ok: true, ids: ['a', 'b'] })

  // Letting the claim go lets go of the mark, then of the session.
  hold?.()
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(released).toBe(1)
  expect((await call(path, 'PATCH', { text: 'again', expectedText: 'edited' })).status).toBe(200)

  // A paused queue lets the session go at once, whatever kind of message waits.
  await call(`/conversations/${SESSION}/mexerica-queue/stop`, 'POST')
  expect(await holdQueueForStart(OWNER, SESSION, release)).toBeNull()
  expect(released).toBe(2)

  // Every flag off leaves the claim as it was.
  const previous = { ...config.mexericaMessageQueue }

  Object.assign(config.mexericaMessageQueue, { queueFirst: false, reorder: false, edit: false })
  expect(await holdQueueForStart(OWNER, SESSION, release)).toBe(release)
  Object.assign(config.mexericaMessageQueue, previous)
})

test('Stop answers once no start can still miss the pause', async () => {
  await park(chat('a', 'one'))
  // A start that claimed the session before the pause, its turn not yet stoppable.
  sessionHeld = true
  onCancel = (count) => {
    if (count === 2) sessionHeld = false
  }
  const stop = await call(`/conversations/${SESSION}/mexerica-queue/stop`, 'POST')

  expect(await stop.json()).toEqual({ ok: true, status: 'requested', paused: true })
  expect(cancels).toHaveLength(2)
  expect(await queueHeldByPause(OWNER, SESSION)).toBe(true)
})

test('a long message is edited from its full text, and a body that is not JSON changes nothing', async () => {
  const long = 'x'.repeat(5_000)

  await park(chat('a', long))
  const listed = (await (
    await call(`/conversations/${SESSION}/queue`, 'GET', undefined, real)
  ).json()) as { messages: { renderedText?: string; text?: string }[] }

  expect(JSON.stringify(listed).includes(long)).toBe(false)
  const full = await call(`/conversations/${SESSION}/mexerica-queue/a`)

  expect(await full.json()).toEqual({ id: 'a', text: long })
  caller = TEAMMATE
  expect((await call(`/conversations/${SESSION}/mexerica-queue/a`)).status).toBe(403)
  caller = OWNER
  expect(
    (
      await call(`/conversations/${SESSION}/mexerica-queue/a`, 'PATCH', {
        text: 'short',
        expectedText: long,
      })
    ).status,
  ).toBe(200)

  await call(`/conversations/${SESSION}/mexerica-queue/stop`, 'POST')
  const bad = await routes.request(`/agent/conversations/${SESSION}/mexerica-queue/resume`, {
    method: 'POST',
    headers: { Authorization: 'Bearer test-token', 'content-type': 'application/json' },
    body: '{"first":',
  })

  expect(bad.status).toBe(400)
  expect(await queueHeldByPause(OWNER, SESSION)).toBe(true)
})

test('moving a new send ahead of a paused message still resumes the queue', async () => {
  await park(chat('a', 'one'))
  await call(`/conversations/${SESSION}/mexerica-queue/stop`, 'POST')
  await park(chat('b', 'new'))
  await call(`/conversations/${SESSION}/mexerica-queue/order`, 'POST', { ids: ['b', 'a'] })

  expect(await ids()).toEqual(['b', 'a'])
  expect(await queueHeldByPause(OWNER, SESSION)).toBe(false)
})

test('Stop with nothing waiting stores no pause', async () => {
  const stop = await call(`/conversations/${SESSION}/mexerica-queue/stop`, 'POST')

  expect(await stop.json()).toEqual({ ok: true, status: 'requested', paused: false })
  await park(chat('a', 'one'))
  expect(await queueHeldByPause(OWNER, SESSION)).toBe(false)
})
