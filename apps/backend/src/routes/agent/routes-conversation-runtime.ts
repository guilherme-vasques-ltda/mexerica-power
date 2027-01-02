// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { getReadableConversation } from '@/lib/agent/db'
import { recordSecretSite, siteAskedFor } from '@/lib/agent/db/pending-decision'
import { canReplyIn } from '@/lib/agent/devices/conversation-computer'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { getActiveAgentRunForSession } from '@/lib/agent/run-store'
import { SECRET_NAME } from '@/lib/agent/tools-skilled/decision-secrets'
import {
  conversationExecutionState,
  putConversationSecret,
  steerConversationRuntime,
} from '@/lib/claude-code-preview/session-execution-state'
import { steeringMessageId, steeringReceipt } from '@/lib/claude-code-preview/steering-receipt'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'
import { redisEnabled } from '@/lib/redis'
import { resolveByReply, steeredReply } from '@/mexerica/chat-connect-reply'
import { agentWroteWaiting } from '@/mexerica/chrome-extension/agent-wrote'
import { mayJoinReply } from '@/mexerica/chrome-extension/model-lock'
import { questionChainStart } from '@/lib/agent/question-chain-start'
import { followSteer } from '@/mexerica/chrome-extension/request-trace'
import { recordAcceptedComposerSend } from '@/mexerica/decision-cards/chat-reply'
import { fromSignedInApp, insertedUnsigned, keepsOwnerRequest } from '@/mexerica/owner-typed'
import { requestQueueToken } from '@/mexerica/queue-sender'
import { reservedObserver } from '@/mexerica/reserved-bots/caller'
import { stopSkybergaSteps } from '@/mexerica/skyberga/steps-stop'
import { reserveForSteer } from '@/mexerica/steer-claim'

import { agent } from './router'
import { stopConversationTurn } from './run-cancel'
import { resolveVerifiedTeamId, readTeamIdCandidate } from './team-scope'

agent.post('/conversations/:sessionId/cancel-runtime', async (c) => {
  const userId = c.get('userId')
  const sessionId = c.req.param('sessionId')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  const conversation = await getReadableConversation(sessionId, userId, teamId)

  if (!conversation) throw new AppError(404, 'not_found', 'Conversation not found')
  if (!(await canReplyIn(conversation, userId)))
    throw new AppError(403, 'conversation_read_only', 'You can only view this conversation')
  const status = await stopConversationTurn(conversation, {
    yieldToPause: true,
    actorUserId: userId,
    human: fromSignedInApp(c),
  })

  // A Continue, a Reassign or a Cancel took the paused turn first: this Stop has no effect.
  if (status === 'pause_settled')
    return c.json(
      { error: { code: 'turn_pause_settled', message: 'This pause was already handled.' } },
      409,
    )

  logEvent('info', 'agent.runtime.cancel_requested', {
    trace_id: c.get('requestId'),
    auth_source: 'authenticated_http',
    user_id: userId,
    team_id: teamId,
    session_id: sessionId,
    runtime_id: conversation.runtimeId,
    status,
  })

  return c.json(
    status === 'runtime_unreachable'
      ? { ok: true, status, message: "The runtime didn't respond; the turn was stopped here." }
      : { ok: true, status },
  )
})

agent.post('/conversations/:sessionId/steer', async (c) => {
  const userId = c.get('userId')
  const sessionId = c.req.param('sessionId')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  const conversation = await getReadableConversation(sessionId, userId, teamId)

  if (!conversation) throw new AppError(404, 'not_found', 'Conversation not found')
  if (!(await canReplyIn(conversation, userId)))
    throw new AppError(403, 'conversation_read_only', 'You can only view this conversation')
  const body = await c.req.json<{ text?: unknown; groupId?: unknown; queuedId?: unknown }>()
  const text = typeof body.text === 'string' ? body.text.trim() : ''
  const groupId = typeof body.groupId === 'string' ? body.groupId : ''
  const queuedId = typeof body.queuedId === 'string' ? body.queuedId : ''

  if (!text && !groupId) throw new AppError(400, 'invalid_request', 'text or groupId is required')
  const runtime = await conversationExecutionState(conversation)
  const refused = (reason: string, extra: Record<string, unknown> = {}) =>
    logEvent('info', 'agent.steer.refused', {
      trace_id: c.get('requestId'),
      session_id: sessionId,
      runtime_id: conversation.runtimeId,
      reason,
      ...extra,
    })

  if (!runtime.actions?.steer) {
    // The runtime's own snapshot decides; these fields say which part of it refused.
    refused('runtime_actions', {
      runtime_state: runtime.state,
      phase: runtime.phase,
      provider_state: runtime.providerState,
      operation: runtime.operation,
      automation_running: runtime.automation?.running,
    })
    throw new AppError(409, 'runtime_steering_unavailable', 'This agent cannot accept steering')
  }
  // Only the turn's actor steers it; anyone else's message waits its turn. Agent,
  // resource and trigger turns act as the session owner, so the owner can steer them.
  // With no run on record to name the actor, nobody does. Without Redis none ever is.
  const active = await getActiveAgentRunForSession(conversation.userId, sessionId)

  if (active ? active.actorUserId !== userId : redisEnabled()) {
    refused(active ? 'another_actor' : 'no_active_run')
    throw new AppError(
      409,
      'runtime_steering_unavailable',
      'Only the person who started the running turn can steer it; send your message to run after it',
    )
  }
  // A waiting message is reserved for the steer, so the queue cannot also start it.
  const reserved = queuedId
    ? await reserveForSteer(conversation, userId, queuedId, groupId, requestQueueToken(c))
    : null
  const claimed = reserved?.message ?? null

  // The model of this reply may not get it: it waits for a turn of its own, which says why.
  const incoming = [{ renderedText: text }, claimed, claimed?.chat?.message].filter(
    (m) => m != null,
  )

  if (!(await mayJoinReply(conversation, incoming, [reservedObserver(c)]))) {
    refused('chrome_model')
    await reserved?.release()
    throw new AppError(
      409,
      'runtime_steering_unavailable',
      'This message runs after the current turn',
    )
  }
  // Mexerica: only text proven to come from the owner's signed-in app keeps the stamp (owner-typed.ts).
  const keepDirect = userId === conversation.userId && keepsOwnerRequest(c, claimed)

  if (!keepDirect) await insertedUnsigned(sessionId)
  const agentWritten = agentWroteWaiting(claimed)
  const messageId = reserved?.messageId ?? steeringMessageId(groupId)
  const startsQuestionChain =
    text && fromSignedInApp(c)
      ? claimed
        ? parseMessageMetadata(claimed.chat?.message?.metadata)?.startsQuestionChain
        : [questionChainStart({ source: 'nuphos' }, messageId)]
      : undefined
  const acceptedAt = new Date()

  // The message may change what is being done on the computer (MEP-1923); never waited on.
  void stopSkybergaSteps(conversation)
  const sent = await steerConversationRuntime(
    conversation,
    {
      text,
      groupId,
      userId,
      // Attributed like a chat message: an agent token's steer is that agent's.
      deviceId:
        c.req.header('X-Mexerica-Device-Id')?.trim() ||
        c.req.header('X-Nuphos-Device-Id')?.trim() ||
        undefined,
      cliToken: c.get('cliToken'),
      keepDirectOwnerProvenance: keepDirect,
      ...(agentWritten ? { agentWritten: true } : {}),
      ...(startsQuestionChain && !agentWritten && !claimed?.chat?.decisionReplyTo
        ? { startsQuestionChain }
        : {}),
      expectedTurnKey: conversation.claudeCodePreviewContext?.activeTurnKey,
    },
    messageId,
  ).catch(async (error: unknown) => {
    // The adapter's own outcome (e.g. promptRequired / noRunningTurn) says why it did not inject.
    if (error instanceof AppError && error.code === 'runtime_steering_unavailable') {
      const runtime = (error.details ?? {}) as { outcome?: unknown; reason?: unknown }

      refused('not_injected', { outcome: runtime.outcome, outcome_reason: runtime.reason })
      // Only a refusal says it was not delivered; after any other failure the
      // reservation stays until the queue's sweep reads the transcript.
      await reserved?.release()
    }
    throw error
  })

  const removed = claimed && (await reserved?.retire())
  const answers = claimed?.chat?.decisionReplyTo

  // Mexerica: a stop in the person's Chrome reaches what they ask for in this turn from here on.
  if (keepDirect && !answers)
    await followSteer(sessionId, conversation.claudeCodePreviewContext?.activeTurnKey)

  // Someone else took it first, as a turn of its own: that turn resolves its request.
  if (claimed && !removed)
    logEvent('warn', 'agent.steer.queued_message_taken', { session_id: sessionId })
  // A waiting answer steered in has reached the agent: no turn of its own will resolve it.
  else if (claimed && answers)
    await resolveByReply(
      sessionId,
      conversation.userId,
      answers,
      steeredReply(claimed, text, groupId),
    )

  if (text && !answers && keepsOwnerRequest(c, claimed))
    await recordAcceptedComposerSend(conversation, { actorUserId: userId, messageId, acceptedAt })

  return c.json({
    ok: true,
    messageId,
    text: sent,
    upload: steeringReceipt(messageId, sent).upload,
  })
})

// The secure input card: the value goes to a file on the runtime and only its
// path comes back. Never log or store the body.
agent.post('/conversations/:sessionId/secrets', async (c) => {
  const userId = c.get('userId')
  const sessionId = c.req.param('sessionId')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  const conversation = await getReadableConversation(sessionId, userId, teamId)

  if (!conversation) throw new AppError(404, 'not_found', 'Conversation not found')
  // The secret lands on the owner's runtime, so only the owner provides it.
  if (conversation.userId !== userId)
    throw new AppError(
      403,
      'secret_owner_only',
      'Only the owner of this conversation can provide a secret',
    )
  const body = await c.req.json<{ name?: unknown; value?: unknown }>()
  const name = typeof body.name === 'string' ? body.name : ''
  const value = typeof body.value === 'string' ? body.value : ''

  if (!SECRET_NAME.test(name) || !value || value.length > 16_384)
    throw new AppError(400, 'invalid_request', 'A valid name and a value up to 16 KB are required')
  const path = await putConversationSecret(conversation, { name, value, userId })
  // Asked for a website's form: `fill` will enter this file only on that site.
  const site = siteAskedFor(conversation, name)

  if (site) await recordSecretSite(sessionId, userId, { path, site })

  logEvent('info', 'agent.secret.saved', {
    trace_id: c.get('requestId'),
    user_id: userId,
    team_id: teamId,
    session_id: sessionId,
    secret_name: name,
  })

  return c.json({ ok: true, path })
})
