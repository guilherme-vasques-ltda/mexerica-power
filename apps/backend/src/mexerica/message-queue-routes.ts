// Routes for the chat's message queue (MEP-162), each behind its own flag and
// announced on /agent/mexerica-queue/capabilities. An app asks before using
// them; a server without them answers 404 and the app keeps its old behaviour.
import { Hono } from 'hono'
import { z } from 'zod'

import { config } from '@/config'
import { getReadableConversation } from '@/lib/agent/db'
import { canReplyIn } from '@/lib/agent/devices/conversation-computer'
import { sessionReleased } from '@/lib/agent/session-released'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'
import { cancelSessionRun, stopConversationTurn } from '@/routes/agent/run-cancel'
import { readTeamIdCandidate, resolveVerifiedTeamId } from '@/routes/agent/team-scope'

import { clearQueuePause, pauseQueue, releaseQueuedLaunch } from './message-queue-pause'
import {
  editOwnQueued,
  MAX_EDITED_TEXT_CHARS,
  readOwnQueued,
  reorderOwnQueued,
} from './message-queue-store'

import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

export type MessageQueueFlags = { queueFirst: boolean; reorder: boolean; edit: boolean }

/** What this server supports, each key present only when on: an old app reads none of them. */
export function messageQueueCapabilities(flags: MessageQueueFlags) {
  return {
    ...(flags.queueFirst ? { queueFirst: true, queuePause: true } : {}),
    ...(flags.reorder ? { queueReorder: true } : {}),
    ...(flags.edit ? { queueEdit: true } : {}),
  }
}

const orderBody = z.object({ ids: z.array(z.string().min(1).max(128)).max(500) })
const resumeBody = z.object({ first: z.string().min(1).max(128).optional() }).optional()
const editBody = z.object({
  text: z.string().max(MAX_EDITED_TEXT_CHARS),
  expectedText: z.string().max(MAX_EDITED_TEXT_CHARS),
})

const EDIT_REFUSALS = {
  not_found: [404, 'not_found', 'This message is no longer waiting'],
  not_sender: [403, 'not_sender', 'Only the person who sent a message can edit it'],
  changed: [409, 'queue_message_changed', 'This message changed; read it again'],
  empty: [400, 'invalid_request', 'A message needs text or an attachment'],
  started: [409, 'queue_message_started', 'This message is already being sent'],
} as const

// A turn the starter was handing over when Stop came may take a moment to become stoppable.
const LAUNCH_STOP_TRIES = 10
const LAUNCH_STOP_DELAY_MS = 300

function unavailable(): never {
  throw new AppError(404, 'mexerica_queue_disabled', 'This server does not support this')
}

function unreadable(): never {
  throw new AppError(503, 'message_queue_unavailable', 'The queue could not be read. Try again.')
}

/** The JSON body; an empty body is undefined, and a body that is not JSON a 400. */
async function json(c: Context): Promise<unknown> {
  const text = await c.req.text()

  if (!text.trim()) return undefined
  try {
    return JSON.parse(text) as unknown
  } catch {
    throw new AppError(400, 'invalid_request', 'Invalid request')
  }
}

function refuse(reason: keyof typeof EDIT_REFUSALS): never {
  const [status, code, message] = EDIT_REFUSALS[reason]

  throw new AppError(status, code, message)
}

function parsed<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value)

  if (!result.success) throw new AppError(400, 'invalid_request', 'Invalid request')

  return result.data
}

/** The conversation, when the caller may send in it. */
async function sendableConversation(c: Context<{ Variables: AuthVariables }>) {
  const userId = c.get('userId')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  const conversation = await getReadableConversation(c.req.param('sessionId') ?? '', userId, teamId)

  if (!conversation) throw new AppError(404, 'not_found', 'Conversation not found')
  if (!(await canReplyIn(conversation, userId)))
    throw new AppError(403, 'conversation_read_only', 'You can only view this conversation')

  return { userId, teamId, conversation }
}

export function createMessageQueueRoutes(
  flags: () => MessageQueueFlags = () => config.mexericaMessageQueue,
) {
  const app = new Hono<{ Variables: AuthVariables }>()

  app.get('/mexerica-queue/capabilities', (c) => c.json(messageQueueCapabilities(flags())))

  // Stop, as the queue-first apps send it: the turn ends and what waits is paused, never dropped.
  app.post('/conversations/:sessionId/mexerica-queue/stop', async (c) => {
    if (!flags().queueFirst) unavailable()
    const { userId, teamId, conversation } = await sendableConversation(c)
    const queue = { userId: conversation.userId, sessionId: conversation.sessionId }
    const { paused, launching } = await pauseQueue(queue)
    const status = await stopConversationTurn(conversation)

    // A paused message already being handed to the agent: its turn is the one stopped.
    if (launching) {
      for (let tries = 0; tries < LAUNCH_STOP_TRIES; tries++) {
        if (await cancelSessionRun(queue.userId, queue.sessionId)) break
        await new Promise((resolve) => setTimeout(resolve, LAUNCH_STOP_DELAY_MS))
      }
      await releaseQueuedLaunch(queue, launching)
    }

    logEvent('info', 'mexerica.queue.stopped', {
      trace_id: c.get('requestId'),
      user_id: userId,
      team_id: teamId,
      session_id: conversation.sessionId,
      paused,
      status,
    })

    return c.json({ ok: true, status, paused })
  })

  // Resume a paused queue; `first` runs one of the caller's own waiting messages before the rest of theirs.
  app.post('/conversations/:sessionId/mexerica-queue/resume', async (c) => {
    if (!flags().queueFirst) unavailable()
    const { userId, conversation } = await sendableConversation(c)
    const queue = { userId: conversation.userId, sessionId: conversation.sessionId }
    const body = parsed(resumeBody, await json(c))

    if (body?.first && !(await reorderOwnQueued(queue, userId, [body.first]))) unreadable()
    await clearQueuePause(queue)
    sessionReleased(queue.userId, queue.sessionId, false)

    return c.json({ ok: true })
  })

  app.post('/conversations/:sessionId/mexerica-queue/order', async (c) => {
    if (!flags().reorder) unavailable()
    const { userId, conversation } = await sendableConversation(c)
    const { ids } = parsed(orderBody, await json(c))
    const order = await reorderOwnQueued(
      { userId: conversation.userId, sessionId: conversation.sessionId },
      userId,
      ids,
    )

    if (!order) unreadable()

    return c.json({ ok: true, ids: order })
  })

  app.patch('/conversations/:sessionId/mexerica-queue/:messageId', async (c) => {
    if (!flags().edit) unavailable()
    const { userId, conversation } = await sendableConversation(c)
    const { text, expectedText } = parsed(editBody, await json(c))
    const result = await editOwnQueued(
      { userId: conversation.userId, sessionId: conversation.sessionId },
      userId,
      c.req.param('messageId'),
      text,
      expectedText,
    )

    if (!result) unreadable()
    if (!result.ok) refuse(result.reason)

    return c.json({ ok: true, text: result.text })
  })

  // The full text to edit: the queue lists only the start of a long message.
  app.get('/conversations/:sessionId/mexerica-queue/:messageId', async (c) => {
    if (!flags().edit) unavailable()
    const { userId, conversation } = await sendableConversation(c)
    const result = await readOwnQueued(
      { userId: conversation.userId, sessionId: conversation.sessionId },
      userId,
      c.req.param('messageId'),
    )

    if (!result.ok) refuse(result.reason)

    return c.json({ id: c.req.param('messageId'), text: result.text })
  })

  return app
}
