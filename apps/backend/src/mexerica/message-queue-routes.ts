// Routes for the chat's message queue (MEP-162), each behind its own flag and
// announced on /agent/mexerica-queue/capabilities. An app asks before using
// them; a server without them answers 404 and the app keeps its old behaviour.
// Queueing a send by default is the apps' part: the server queue is Nuphos's.
import { Hono } from 'hono'
import { z } from 'zod'

import { config } from '@/config'
import { getReadableConversation } from '@/lib/agent/db'
import { canReplyIn } from '@/lib/agent/devices/conversation-computer'
import { AppError } from '@/lib/errors'
import { readTeamIdCandidate, resolveVerifiedTeamId } from '@/routes/agent/team-scope'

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
    ...(flags.queueFirst ? { queueFirst: true } : {}),
    ...(flags.reorder ? { queueReorder: true } : {}),
    ...(flags.edit ? { queueEdit: true } : {}),
  }
}

const orderBody = z.object({ ids: z.array(z.string().min(1).max(128)).max(500) })
const editBody = z.object({
  text: z.string().max(MAX_EDITED_TEXT_CHARS),
  expectedText: z.string().max(MAX_EDITED_TEXT_CHARS).optional(),
})

const EDIT_REFUSALS = {
  not_found: [404, 'not_found', 'This message changed or is no longer waiting'],
  not_sender: [403, 'not_sender', 'Only the person who sent a message can edit it'],
  changed: [409, 'queue_message_changed', 'This message changed; read it again'],
  empty: [400, 'invalid_request', 'A message needs text or an attachment'],
  too_long: [413, 'message_too_long', 'This message is too long'],
} as const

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

  // The edited message waits under a new id, its version: an edit from a stale view finds 404.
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

    return c.json({ ok: true, id: result.id, text: result.text })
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

    return c.json({ id: result.id, text: result.text })
  })

  return app
}
