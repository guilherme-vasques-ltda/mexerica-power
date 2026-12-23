// Routes for the chat's message queue (MEP-162), each behind its own flag and
// announced on /agent/mexerica-queue/capabilities. An app asks before using
// them; a server without them answers 404 and the app keeps its old behaviour.
// Queueing a send by default is the apps' part: the server queue is Nuphos's.
import { Hono } from 'hono'
import { z } from 'zod'

import { config } from '@/config'
import { getReadableConversation } from '@/lib/agent/db'
import { canReplyIn } from '@/lib/agent/devices/conversation-computer'
import { activeRunForSession } from '@/lib/agent/run-admission'
import { AppError } from '@/lib/errors'
import { readTeamIdCandidate, resolveVerifiedTeamId } from '@/routes/agent/team-scope'

import { OFFLINE_SEND_CAPABILITY } from './chat-receipts/send-once'
import { newComputerWaitsAllowed } from './computer-wait/maintenance'
import { COMPUTER_WAIT_CAPABILITY } from './computer-wait/routes'
import { reorderOwnQueued } from './message-queue-store'

import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

export type MessageQueueFlags = { queueFirst: boolean; reorder: boolean }

/** What this server supports, each key present only when on: an old app reads none of them. */
export function messageQueueCapabilities(flags: MessageQueueFlags) {
  return {
    ...(flags.queueFirst ? { queueFirst: true } : {}),
    ...(flags.reorder ? { queueReorder: true } : {}),
  }
}

const orderBody = z.object({ ids: z.array(z.string().min(1).max(128)).max(500) })

function unavailable(): never {
  throw new AppError(404, 'mexerica_queue_disabled', 'This server does not support this')
}

function unreadable(): never {
  throw new AppError(503, 'message_queue_unavailable', 'The queue could not be read. Try again.')
}

function tooLarge(): never {
  throw new AppError(
    413,
    'message_queue_too_large',
    'This queue is too long to reorder. Remove some messages and try again.',
  )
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
  waitsAllowed: () => boolean = newComputerWaitsAllowed,
  offlineSend: () => boolean = () => config.mexericaOfflineSend,
) {
  const app = new Hono<{ Variables: AuthVariables }>()

  app.get('/mexerica-queue/capabilities', (c) => {
    const allowNew = waitsAllowed()

    c.header('Cache-Control', 'no-store')

    return c.json({
      ...messageQueueCapabilities(flags()),
      ...(offlineSend() ? { offlineSend: OFFLINE_SEND_CAPABILITY } : {}),
      computerWait: {
        ...COMPUTER_WAIT_CAPABILITY,
        firstMessage: allowNew,
        promote: allowNew,
        offer: allowNew,
      },
    })
  })

  app.post('/conversations/:sessionId/mexerica-queue/order', async (c) => {
    if (!flags().reorder) unavailable()
    const { userId, conversation } = await sendableConversation(c)
    const { ids } = parsed(orderBody, await json(c))
    const running = await activeRunForSession(conversation.userId, conversation.sessionId)
    const order = await reorderOwnQueued(
      { userId: conversation.userId, sessionId: conversation.sessionId },
      userId,
      ids,
      running?.streamId,
    )

    if (order === 'too_large') tooLarge()
    if (order === 'unavailable') unreadable()

    return c.json({ ok: true, ids: order.result })
  })

  return app
}
