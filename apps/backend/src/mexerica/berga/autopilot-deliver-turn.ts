// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { systemSender } from '@/lib/agent/message-metadata'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { persistedMessageToUiMessage } from '@/routes/mcp/transcript'

import { auditEntry, isAcceptedPhaseFrame, safeAudit } from './autopilot-deliver-safety'
import { normalizeRuntimeError, raceDeadline } from './autopilot-gateway'

import type { SendClaim } from './autopilot-audit'
import type { AuditSink } from './autopilot-deliver-safety'
import type { AutopilotDeliveryMode } from './autopilot-store'
import type { Scope } from './proposal-store'
import type { AgentConversation, AgentMessage } from '@/lib/agent/db'
import type { AgentRunOutcome, TriggerRunParams } from '@/lib/agent/turn-runner'
import type { UIMessage } from 'ai'

export const AUTOPILOT_ASSISTED_SENDER_ID = 'berga-autopilot:assisted'
export const AUTOPILOT_AUTO_SENDER_ID = 'berga-autopilot:auto'

export type AutopilotSendResult = {
  ok: true
  id: string
  sessionId: string
  messageId: string
  sentAt: string
  mode: AutopilotDeliveryMode
}

export type TurnLaunchDeps = AuditSink & {
  acceptTimeoutMs: number
  hasDeliveredMessage: (userId: string, sessionId: string, messageId: string) => Promise<boolean>
  runTurn: (params: TriggerRunParams) => Promise<AgentRunOutcome>
  signToken: (userId: string) => string
}

export type TurnContext = {
  deps: TurnLaunchDeps
  scope: Scope
  claim: SendClaim
  mode: AutopilotDeliveryMode
  replyText: string
  messageId: string
  locale: string | undefined
  releaseRun: () => void
}

async function settleFailedStart(
  ctx: TurnContext,
  runPromise: Promise<AgentRunOutcome>,
  error: unknown,
): Promise<never> {
  const { deps, scope, claim, mode, replyText, messageId, releaseRun } = ctx
  const { proposal, sendLeaseId } = claim
  const normalized = normalizeRuntimeError(error) ?? error
  const timedOut = error instanceof AppError && error.code === 'berga_autopilot_timeout'

  if (timedOut) {
    // Keep the exclusive run lock held until the in-flight turn actually settles.
    void runPromise
      .then(
        (outcome) => outcome.status === 'completed',
        () =>
          deps.hasDeliveredMessage(scope.userId, proposal.sessionId, messageId).catch(() => false),
      )
      .then(async (persisted) => {
        if (persisted)
          await deps.completeSend(scope, proposal._id, sendLeaseId, { messageId, mode }, deps.now())
        else await deps.releaseSend(scope, proposal._id, sendLeaseId, 'open', deps.now())
      })
      .catch((cleanupErr: unknown) => {
        logError('mexerica.berga.autopilot_timeout_cleanup_failed', cleanupErr, {
          team_id: scope.teamId,
          proposal_id: proposal._id,
        })
      })
      .finally(releaseRun)
  } else {
    const persisted = await deps
      .hasDeliveredMessage(scope.userId, proposal.sessionId, messageId)
      .catch(() => false)

    if (persisted)
      await deps.completeSend(scope, proposal._id, sendLeaseId, { messageId, mode }, deps.now())
    else await deps.releaseSend(scope, proposal._id, sendLeaseId, 'open', deps.now())
    releaseRun()
  }
  await safeAudit(
    deps,
    scope,
    auditEntry(proposal, mode, 'failed_delivery', {
      detailCode: normalized instanceof AppError ? normalized.code : 'delivery_error',
      messageId,
      replyChars: replyText.length,
    }),
  )
  throw normalized
}

/** Starts an exclusive `agent.resource` turn and resolves once durably accepted (or fails cleanly). */
export async function startClaimedTurn(
  ctx: TurnContext,
  history: { conversation: AgentConversation; messages: AgentMessage[] },
): Promise<AutopilotSendResult> {
  const { deps, scope, claim, mode, replyText, messageId, locale, releaseRun } = ctx
  const { proposal, sendLeaseId } = claim
  const prior = history.messages
    .map(persistedMessageToUiMessage)
    .filter((entry): entry is UIMessage => entry !== null)
  const senderId = mode === 'auto' ? AUTOPILOT_AUTO_SENDER_ID : AUTOPILOT_ASSISTED_SENDER_ID
  const replyMessage: UIMessage = {
    id: messageId,
    role: 'user',
    metadata: systemSender(senderId, 'BERGA Autopilot'),
    parts: [{ type: 'text', text: replyText }],
  }
  let resolveAccepted!: () => void
  const accepted = new Promise<void>((resolve) => {
    resolveAccepted = resolve
  })
  const runPromise = deps.runTurn({
    userId: scope.userId,
    teamId: scope.teamId,
    sessionId: proposal.sessionId,
    nuphosToken: deps.signToken(scope.userId),
    messages: [...prior, replyMessage],
    firstMessage: history.conversation.firstMessage,
    source: 'agent.resource',
    origin: 'trigger',
    locale: locale ?? history.conversation.metadata?.locale ?? 'en',
    frameSink: {
      frame: (raw) => {
        if (isAcceptedPhaseFrame(raw)) resolveAccepted()
      },
      done: () => {
        /* terminal state observed through runPromise */
      },
    },
  })
  const runSettled = runPromise.then((outcome) => {
    if (outcome.status === 'failed') throw new Error('Autopilot turn failed before acceptance.')
    resolveAccepted()
  })

  runSettled.catch(() => {
    /* observed via raceDeadline or background runPromise handler */
  })
  try {
    await raceDeadline(() => Promise.race([accepted, runSettled]), deps.acceptTimeoutMs)
  } catch (error) {
    return settleFailedStart(ctx, runPromise, error)
  }
  const sentAt = deps.now()

  await deps.completeSend(scope, proposal._id, sendLeaseId, { messageId, mode }, sentAt)
  await safeAudit(
    deps,
    scope,
    auditEntry(proposal, mode, mode === 'auto' ? 'sent_auto' : 'sent_assisted', {
      messageId,
      replyChars: replyText.length,
    }),
  )
  void runPromise
    .catch((error: unknown) => {
      logError('mexerica.berga.autopilot_turn_failed', error, {
        team_id: scope.teamId,
        proposal_id: proposal._id,
        session_id: proposal.sessionId,
      })
    })
    .finally(releaseRun)

  return {
    ok: true,
    id: proposal._id,
    sessionId: proposal.sessionId,
    messageId,
    sentAt: sentAt.toISOString(),
    mode,
  }
}
