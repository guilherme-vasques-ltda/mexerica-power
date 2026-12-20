// MEP-796: a held send that did not run comes back to its sender as a draft. Reading it
// never sends it: the sender reviews it in the composer and sends it again, as a new message.
import { Hono } from 'hono'
import { z } from 'zod'

import { getReadableConversation } from '@/lib/agent/db'
import { canReplyIn } from '@/lib/agent/devices/conversation-computer'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'
import { parseWithSchema } from '@/routes/agent/api-route'
import { admitComputerWaitRequest } from '@/routes/agent/chat-computer-wait'
import { readTeamIdCandidate, resolveVerifiedTeamId } from '@/routes/agent/team-scope'

import { newComputerWaitsAllowed } from './maintenance'
import { promoteQueuedSend } from './promotion'
import { dismissComputerWaitDraft, recoverableComputerWait } from './queries'
import { COMPUTER_WAIT_MAX_MS, computerWaits } from './store'

import type { AgentChatBody } from '@/routes/agent/types'
import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

/** What /agent/mexerica-queue/capabilities says about held sends. */
export const COMPUTER_WAIT_CAPABILITY = {
  version: 3,
  maxWaitSeconds: COMPUTER_WAIT_MAX_MS / 1000,
  cancel: true,
  prepareDraft: true,
  firstMessage: true,
  attachments: true,
  promote: true,
  offer: true,
} as const

const promotion = z.object({
  intentId: z.string().regex(/^[\w-]{1,128}$/),
  expectedRuntimeId: z.string().min(1).optional(),
  teamId: z.string().optional(),
})

/** The sender's scope in a conversation they can still send in. */
async function senderScope(c: Context<{ Variables: AuthVariables }>) {
  const userId = c.get('userId')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  const conversation = await getReadableConversation(c.req.param('sessionId') ?? '', userId, teamId)

  if (!conversation?.teamId) throw new AppError(404, 'not_found', 'Conversation not found')
  if (!(await canReplyIn(conversation, userId)))
    throw new AppError(403, 'conversation_read_only', 'You can only view this conversation')

  return { teamId: conversation.teamId, sessionId: conversation.sessionId, actorUserId: userId }
}

const notFound = () => new AppError(404, 'not_found', 'This message is no longer available')

export function createComputerWaitRoutes(allowsNew = newComputerWaitsAllowed) {
  const app = new Hono<{ Variables: AuthVariables }>()
  const requireNewWaits = () => {
    if (!allowsNew())
      throw new AppError(503, 'computer_wait_paused', 'New computer waits are temporarily paused')
  }

  app.post('/conversations/:sessionId/computer-waits', async (c) => {
    requireNewWaits()
    const body = await c.req.json<AgentChatBody>().catch(() => null)

    if (!body || body.id !== c.req.param('sessionId'))
      throw new AppError(400, 'invalid_request', 'Conversation scope does not match')
    const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c, body.teamId))

    return await admitComputerWaitRequest(
      c,
      body,
      teamId,
      c.req.header('X-Atlas-Locale') ?? 'en-US',
    )
  })

  // An ordinary queued send, still waiting, held for its computer for up to 24 hours instead.
  app.post('/conversations/:sessionId/queue/:messageId/computer-wait', async (c) => {
    requireNewWaits()
    const body = parseWithSchema(promotion, await c.req.json().catch(() => null), 'invalid_request')
    const userId = c.get('userId')
    const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c, body.teamId))
    const conversation = await getReadableConversation(
      c.req.param('sessionId') ?? '',
      userId,
      teamId,
    )

    if (!conversation?.teamId) throw new AppError(404, 'not_found', 'Conversation not found')
    c.header('Cache-Control', 'no-store')

    return c.json(
      await promoteQueuedSend({
        conversation,
        userId,
        messageId: c.req.param('messageId'),
        intentId: body.intentId,
        ...(body.expectedRuntimeId ? { expectedRuntimeId: body.expectedRuntimeId } : {}),
      }),
      202,
    )
  })

  app.get('/conversations/:sessionId/computer-waits/by-intent/:intentId', async (c) => {
    const scope = await senderScope(c)
    const intentId = c.req.param('intentId')
    const wait = await computerWaits().findOne({ ...scope, intentId })

    if (!wait) throw notFound()
    c.header('Cache-Control', 'no-store')

    return c.json({
      waitId: wait._id,
      intentId: wait.intentId,
      messageId: wait.messageId,
      status: wait.status,
      expiresAt: wait.expiresAt.toISOString(),
      serverNow: new Date().toISOString(),
    })
  })

  app.get('/conversations/:sessionId/computer-waits/:waitId/draft', async (c) => {
    const scope = await senderScope(c)
    const waitId = c.req.param('waitId')
    const wait = await recoverableComputerWait(scope, waitId)
    const message = wait?.item?.chat?.message

    if (!wait || !message) throw notFound()
    logEvent('info', 'agent.computer_wait.draft_prepared', {
      wait_id: wait._id,
      session_id: wait.sessionId,
      status: wait.status,
    })
    c.header('Cache-Control', 'no-store')

    return c.json({
      sourceWaitId: wait._id,
      status: wait.status,
      // The message in full: the queue keeps only a preview of long ones.
      text: message.parts
        .flatMap((part) => (part.type === 'text' && part.text ? [part.text] : []))
        .join('\n\n'),
      // Already uploaded and kept for the draft: the composer attaches them as they are.
      attachments: (wait.attachments ?? []).map((attachment) => ({
        groupId: attachment.groupId,
        files: attachment.files,
      })),
      ...(wait.item?.metadata?.mentions?.length ? { mentions: wait.item.metadata.mentions } : {}),
      automaticSend: false,
    })
  })

  app.delete('/conversations/:sessionId/computer-waits/:waitId/draft', async (c) => {
    const scope = await senderScope(c)

    if (!(await dismissComputerWaitDraft(scope, c.req.param('waitId')))) throw notFound()

    return c.json({ ok: true })
  })

  return app
}
