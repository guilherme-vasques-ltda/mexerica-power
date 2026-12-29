// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import { agent } from './router'
import { readTeamIdCandidate, resolveVerifiedTeamId } from './team-scope'

import { getReadableConversation } from '@/lib/agent/db'
import { snoozeInputRequest } from '@/lib/agent/db/pending-decision'
import { answerDecision, dismissDecision } from '@/lib/agent/decision-answer'
import { answerWithSameScreen } from '@/lib/agent/decision-same-screen'
import { canReplyIn } from '@/lib/agent/devices/conversation-computer'
import { createMessageMetadata } from '@/lib/agent/message-attribution'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'
import { confirmedSuggestion, rememberAnswer } from '@/mexerica/berga/answer-suggestions'
import {
  confirmHistoryV2,
  confirmRequestPeriod,
  isHistoryV2,
  isRequestPeriod,
} from '@/mexerica/berga/request-period-suggestions'
import { fromSignedInApp, isAgentCaller } from '@/mexerica/berga/guard'
import { answerableTopicDecision, openTopicDecisionFilter } from '@/mexerica/bot-topics/decisions'
import { resolveBotTopicRoot } from '@/mexerica/bot-topics/root'
import { setChatConnectPublisher } from '@/mexerica/chat-connect-publisher'
import { resolveByReply } from '@/mexerica/chat-connect-reply'
import { answerHasAttachments } from '@/mexerica/decision-answer-files/validate'
import { answeringRevision } from '@/mexerica/decision-revision'
import { explainDecision } from '@/mexerica/question-explain/request'

import type { AgentConversation } from '@/lib/agent/db'

const choices = z.array(z.string().trim().min(1).max(300)).max(10)
const text = z.string().trim().min(1).max(8_000)
const attachments = z
  .array(z.string().regex(/^[0-9a-f]{24}$/u))
  .min(1)
  .max(20)
const oneAnswer = z.object({
  choices: choices.optional(),
  text: text.optional(),
  attachments: attachments.optional(),
})
const answerBody = oneAnswer
  .extend({
    questions: z.array(oneAnswer.strict()).max(4).optional(),
    answeredIn: z.literal('inbox').optional(),
    suggestedFrom: z.string().min(1).max(200).optional(),
    editedSuggestion: z.literal(true).optional(),
    revision: z.number().int().nonnegative().optional(),
  })
  .strict()
  .refine(
    (answer) =>
      answer.choices?.length ||
      answer.text ||
      answer.questions?.length ||
      answer.attachments?.length,
  )
const resolveBody = z.object({
  resolution: z.enum(['answered', 'dismissed']),
  reason: z.string().trim().max(1_000).optional(),
})
const SNOOZE_MAX_MS = 30 * 24 * 3_600_000
const snoozeBody = z.object({ until: z.string().datetime({ offset: true }).nullable() })

/** Marks a question answered, or dismisses it: closed, and the agent that asked is told. */
agent.post('/conversations/:sessionId/decisions/:toolCallId/resolve', async (c) => {
  const userId = c.get('userId')
  const sessionId = c.req.param('sessionId')
  const toolCallId = c.req.param('toolCallId')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  const conversation = await getReadableConversation(sessionId, userId, teamId)

  if (!conversation) throw new AppError(404, 'not_found', 'Conversation not found')
  if (!(await canReplyIn(conversation, userId)))
    throw new AppError(403, 'conversation_read_only', 'You can only view this conversation')
  const body = resolveBody.safeParse(await c.req.json().catch(() => null))

  if (!toolCallId || toolCallId.length > 200 || !body.success)
    throw new AppError(400, 'invalid_request', 'A question id and resolution are required')
  const { resolution, reason } = body.data
  const resolved =
    resolution === 'dismissed'
      ? await dismiss(conversation, toolCallId, userId, reason)
      : await resolveByReply(sessionId, conversation.userId, toolCallId)

  if (resolved)
    logEvent('info', 'agent.pending_decision.resolved', {
      user_id: userId,
      session_id: sessionId,
      tool_call_id: toolCallId,
      resolution,
    })

  return c.json({ ok: true, resolved })
})

/** Dismissing tells the agent that asked, and says so when there was nothing left to dismiss. */
async function dismiss(
  conversation: AgentConversation,
  requestId: string,
  userId: string,
  reason: string | undefined,
) {
  if (!conversation.teamId) throw new AppError(404, 'not_found', 'Conversation not found')
  const { sender } = await createMessageMetadata(userId, 'nuphos')

  await dismissDecision({
    conversation,
    requestId,
    actor: { id: userId, displayName: sender.displayName },
    teamId: conversation.teamId,
    reason,
  })

  return true
}

/**
 * The owner snoozes a question out of their Inbox until a time, or brings it
 * back with `until: null`. It stays open and the agent is not told.
 */
agent.post('/conversations/:sessionId/decisions/:requestId/snooze', async (c) => {
  const userId = c.get('userId')
  const sessionId = c.req.param('sessionId')
  const requestId = c.req.param('requestId')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  const conversation = await getReadableConversation(sessionId, userId, teamId)

  if (!conversation) throw new AppError(404, 'not_found', 'Conversation not found')
  if (conversation.userId !== userId)
    throw new AppError(403, 'forbidden', 'Only the owner can snooze a question in their Inbox')
  const body = snoozeBody.safeParse(await c.req.json().catch(() => null))
  const until = body.success && body.data.until ? new Date(body.data.until) : null
  const wait = until ? until.getTime() - Date.now() : 0

  if (!body.success || requestId.length > 200 || wait < 0 || wait > SNOOZE_MAX_MS)
    throw new AppError(400, 'invalid_request', 'Snooze until a time within the next 30 days')
  if (!(await snoozeInputRequest(sessionId, userId, requestId, until)))
    throw new AppError(409, 'decision_already_answered', 'This question is no longer open')

  return c.json({ ok: true, snoozedUntil: until?.toISOString() ?? null })
})

/**
 * Mexerica (MEP-1740): a person asks for the question in plainer words. It stays open, with the
 * same options: this is never an answer, an approval or a refusal.
 */
agent.post('/conversations/:sessionId/decisions/:requestId/explain', async (c) => {
  const userId = c.get('userId')
  const sessionId = c.req.param('sessionId')
  const requestId = c.req.param('requestId')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  const conversation = await getReadableConversation(sessionId, userId, teamId)

  if (!conversation?.teamId || requestId.length > 200)
    throw new AppError(404, 'not_found', 'Conversation not found')
  if (!(await canReplyIn(conversation, userId)))
    throw new AppError(403, 'conversation_read_only', 'You can only view this conversation')
  const { sender } = await createMessageMetadata(userId, 'nuphos')

  await explainDecision({
    conversation,
    requestId,
    actor: { id: userId, displayName: sender.displayName },
    teamId: conversation.teamId,
  })
  logEvent('info', 'agent.pending_decision.explain_asked', {
    user_id: userId,
    session_id: sessionId,
    tool_call_id: requestId,
  })

  return c.json({ ok: true })
})

/** A person answers a question: no message is sent; the asking agent is woken with the answer. */
agent.post('/conversations/:sessionId/decisions/:requestId/answer', async (c) => {
  const userId = c.get('userId')
  const sessionId = c.req.param('sessionId')
  const requestId = c.req.param('requestId')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  const conversation = await getReadableConversation(sessionId, userId, teamId)
  const botTopicOf = c.req.query('botTopicOf')

  if (!conversation?.teamId) throw new AppError(404, 'not_found', 'Conversation not found')
  if (
    botTopicOf !== undefined &&
    (!botTopicOf ||
      isAgentCaller(c) ||
      conversation.botTopicOf !== botTopicOf ||
      conversation.archivedAt ||
      conversation.userId !== userId ||
      conversation.teamId !== teamId ||
      !(await resolveBotTopicRoot(conversation)))
  )
    throw new AppError(404, 'not_found', 'Conversation not found')
  if (!(await canReplyIn(conversation, userId)))
    throw new AppError(403, 'conversation_read_only', 'You can only view this conversation')
  const body = answerBody.safeParse(await c.req.json().catch(() => null))

  if (!body.success || requestId.length > 200)
    throw new AppError(400, 'invalid_request', 'An answer needs choices, text or questions')
  const { suggestedFrom, revision, editedSuggestion, ...answer } = body.data
  const byOwner = conversation.userId === userId && fromSignedInApp(c)

  if (answerHasAttachments(answer) && (!byOwner || suggestedFrom || botTopicOf !== undefined))
    throw new AppError(
      403,
      'decision_not_answerable',
      'Only the owner can attach files to this question',
    )
  const recovered = suggestedFrom !== undefined && isRequestPeriod(suggestedFrom)
  const suggestion =
    suggestedFrom !== undefined && byOwner && botTopicOf === undefined
      ? recovered
        ? await confirmRequestPeriod(
            conversation,
            requestId,
            suggestedFrom,
            revision,
            answer,
            !!editedSuggestion,
          )
        : await (isHistoryV2(suggestedFrom) ? confirmHistoryV2 : confirmedSuggestion)(
            conversation,
            requestId,
            suggestedFrom,
            answer,
          )
      : null

  if (suggestedFrom !== undefined && !suggestion)
    throw new AppError(409, 'suggestion_changed', 'This suggestion is no longer available')
  const { sender } = await createMessageMetadata(userId, 'nuphos')

  const args = {
    conversation,
    requestId,
    answer,
    actor: { id: userId, displayName: sender.displayName, avatarURL: sender.avatarURL },
    teamId: conversation.teamId,
    ...(revision !== undefined ? { expectedRevision: revision } : {}),
  }
  const asked = { sessionId, userId: conversation.userId, requestId }

  if (botTopicOf !== undefined) {
    const request = await answerableTopicDecision(conversation, requestId)

    if (!request)
      throw new AppError(
        409,
        'decision_not_answerable',
        'This question is no longer available here',
      )
    const activeTopic = {
      botTopicOf,
      teamId: conversation.teamId,
      request: openTopicDecisionFilter(),
    }

    await answeringRevision(asked, revision, () =>
      answerDecision({ expectedRevision: request.revision ?? 0, ...args, activeTopic }),
    )
  } else if (suggestion) {
    const request = conversation.inputRequests?.find((entry) => entry.id === requestId)

    await answeringRevision(asked, revision, () =>
      answerDecision({
        expectedRevision: request?.revision ?? 0,
        ...args,
        ...(recovered
          ? { privateTeamId: conversation.teamId }
          : { bergaSaidAt: suggestion.answeredAt }),
      }),
    )
  } else await answeringRevision(asked, revision, () => answerWithSameScreen(args))
  // A confirmed suggestion is not a new source: the date shown stays the one the person said it on.
  if (byOwner && !suggestion && !answerHasAttachments(answer))
    await rememberAnswer(conversation, requestId, answer)
  logEvent('info', 'agent.pending_decision.answered', {
    user_id: userId,
    session_id: sessionId,
    tool_call_id: requestId,
  })

  return c.json({ ok: true })
})

// A Mexerica Plugins card is answered here too, once the server checked what the answer says.
setChatConnectPublisher(async (args) => {
  const { sender } = await createMessageMetadata(args.userId, 'nuphos')

  await answerDecision({
    conversation: args.conversation,
    requestId: args.requestId,
    answer: {},
    actor: { id: args.userId, displayName: sender.displayName, avatarURL: sender.avatarURL },
    teamId: args.teamId,
    verifiedChatConnect: async (pending) => {
      const text = await args.answer(pending)

      return text === null ? null : { text }
    },
  })
})
