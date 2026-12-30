// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import { getReadableConversation } from '@/lib/agent/db'
import { canReplyIn } from '@/lib/agent/devices/conversation-computer'
import {
  findPendingPreviewWait,
  takePreviewDecision,
} from '@/lib/claude-code-preview/decision-waiter'
import { recordNativeCuaSummaryRead } from '@/lib/claude-code-preview/native-cua-summary-receipt'
import { decideToolApproval } from '@/lib/claude-code-preview/tool-approval-decide'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'
import { explainApproval } from '@/mexerica/approval-explain/request'
import { readApprovalSource } from '@/mexerica/approval-source/read'
import { appClick } from '@/mexerica/berga/autonomy-read-click'
import { isAgentCaller } from '@/mexerica/berga/guard'
import { localeOf } from '@/mexerica/chat-settings/outcome'
import { answerLateApproval } from '@/mexerica/decision-cards/late-answer'
import { setApprovalAside } from '@/mexerica/decision-cards/set-aside'
import { finishApprovalWait } from '@/mexerica/decision-cards/store'

import { agent } from './router'
import {
  assertConversationSendable,
  readTeamIdCandidate,
  resolveVerifiedTeamId,
} from './team-scope'

const body = z
  .object({
    decision: z.enum(['allow', 'reject', 'again', 'dismiss']),
    waitId: z.string().min(1).max(128).optional(),
    resolutionId: z.guid().optional(),
    duration: z.literal('sevenDays').optional(),
  })
  .strict()

/**
 * Reads the acting user's pending approval details without recording them in the run frames: the
 * native summary, and the call itself for an app that opened the chat after its card was asked.
 */
agent.get('/conversations/:sessionId/tool-approvals/:toolCallId', async (c) => {
  if (c.req.method !== 'GET')
    throw new AppError(405, 'method_not_allowed', 'Use GET to read the approval details')
  const userId = c.get('userId')
  const sessionId = c.req.param('sessionId')
  const waitId = c.req.param('toolCallId').replace(/^openab:/, '')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))

  if (!(await assertConversationSendable(sessionId, userId, teamId)))
    throw new AppError(404, 'not_found', 'Conversation not found')
  if (!waitId || waitId.length > 200)
    throw new AppError(400, 'invalid_request', 'A tool call id is required')
  const wait = await findPendingPreviewWait({ userId, sessionId, waitId })

  const summary = wait?.nativeCuaSummary
  // Any other request keeps its stream open, so its card is there to be read.
  const call = wait?.kind === 'authorization-rule' && !isAgentCaller(c) ? wait.toolCall : undefined

  if (!wait || (!summary && !call))
    throw new AppError(404, 'not_found', 'No pending approval summary')
  if (summary) await recordNativeCuaSummaryRead(wait)
  c.header('Cache-Control', 'no-store')

  return c.json({ summary, call })
})

/**
 * Mexerica (MEP-1830): the waiting action in plain words, for the person who decides it. It is never
 * an approval or a refusal: the card stays open with the same choices.
 */
agent.post('/conversations/:sessionId/tool-approvals/:waitId/explain', async (c) => {
  const userId = c.get('userId')
  const sessionId = c.req.param('sessionId')
  const waitId = c.req.param('waitId').replace(/^openab:/, '')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  const conversation = await getReadableConversation(sessionId, userId, teamId)

  if (!conversation?.teamId || !waitId || waitId.length > 200)
    throw new AppError(404, 'not_found', 'Conversation not found')
  if (isAgentCaller(c))
    throw new AppError(403, 'wrong_principal', 'This requires a person’s answer')
  if (conversation.userId !== userId && !(await canReplyIn(conversation, userId)))
    throw new AppError(403, 'conversation_read_only', 'You can only view this conversation')
  const card = conversation.approvalCards?.find((entry) => entry.waitId === waitId)

  if (card && card.actorUserId !== userId)
    throw new AppError(403, 'wrong_principal', 'This request waits for someone else')
  const explanation = await explainApproval({
    userId,
    teamId: conversation.teamId,
    sessionId,
    waitId,
    locale: localeOf(c, conversation),
  })

  logEvent('info', 'agent.tool_approval.explained', { session_id: sessionId, wait_id: waitId })
  c.header('Cache-Control', 'no-store')

  return c.json(explanation)
})

/** The quoted message of this exact pending action, only for the person who decides. */
agent.get('/conversations/:sessionId/tool-approvals/:waitId/source', async (c) => {
  c.header('Cache-Control', 'no-store')
  const userId = c.get('userId')
  const sessionId = c.req.param('sessionId')
  const waitId = c.req.param('waitId').replace(/^openab:/, '')
  const toolCallId = c.req.query('toolCallId')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))

  if (!teamId || !waitId || waitId.length > 200 || !toolCallId || toolCallId.length > 200)
    throw new AppError(404, 'not_found', 'Approval source is unavailable')
  if (isAgentCaller(c))
    throw new AppError(403, 'wrong_principal', 'This requires a person’s answer')

  return c.json(await readApprovalSource({ teamId, userId, sessionId, waitId, toolCallId }))
})

/** The owner allows or rejects a tool call their conversation's turn is waiting on. */
agent.post('/conversations/:sessionId/tool-approvals/:toolCallId', async (c) => {
  const userId = c.get('userId')
  const sessionId = c.req.param('sessionId')
  const toolCallId = c.req.param('toolCallId')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  const conversation = await getReadableConversation(sessionId, userId, teamId)

  if (!conversation) throw new AppError(404, 'not_found', 'Conversation not found')
  const parsed = body.safeParse(await c.req.json().catch(() => null))

  if (!toolCallId || toolCallId.length > 200 || !parsed.success)
    throw new AppError(400, 'invalid_request', 'A tool call id and a decision are required')
  if (isAgentCaller(c))
    throw new AppError(403, 'wrong_principal', 'This requires a person’s answer')
  if (
    conversation.userId !== userId &&
    (!parsed.data.waitId || !(await canReplyIn(conversation, userId)))
  )
    throw new AppError(403, 'not_owner', "Only the conversation's owner can decide this request")
  const { waitId, resolutionId, decision, duration } = parsed.data
  const card = conversation.approvalCards?.find(
    (entry) => entry.toolCallId === toolCallId && (!waitId || entry.waitId === waitId),
  )

  if (card && card.actorUserId !== userId)
    throw new AppError(403, 'wrong_principal', 'This request waits for someone else')
  if (decision === 'again' || decision === 'dismiss') {
    const reply = card && (await setApprovalAside(conversation, card, decision, resolutionId))

    if (reply) return c.json(reply)
    throw new AppError(409, 'request_expired', 'This request has expired or was already decided')
  }
  const late = () =>
    answerLateApproval(conversation, {
      actorUserId: userId,
      toolCallId,
      waitId,
      choice: decision,
      resolutionId,
    })

  if (card && card.status !== 'waiting') {
    const reply = await late()

    if (reply) return c.json(reply)
    throw new AppError(409, 'request_expired', 'This request has expired or was already decided')
  }
  const result = await decideToolApproval({
    userId,
    sessionId,
    toolCallId,
    waitId,
    decision,
    appClick: appClick(c.var, conversation, duration),
  })

  if (result === 'forbidden')
    throw new AppError(403, 'wrong_principal', 'This request waits for someone else')
  if (result === 'expired') {
    // The deadline may have won just after the conversation was loaded.
    if (card && (await takePreviewDecision(userId, sessionId, card.waitId))?.timedOut)
      await finishApprovalWait({ userId, sessionId, waitId: card.waitId }, 'timed_out')
    const reply = card ? await late() : null

    if (reply) return c.json(reply)
    throw new AppError(409, 'request_expired', 'This request has expired or was already decided')
  }
  logEvent('info', 'agent.tool_approval.decided', {
    session_id: sessionId,
    tool_call_id: toolCallId,
    decision: parsed.data.decision,
  })

  return c.json({ ok: true })
})
