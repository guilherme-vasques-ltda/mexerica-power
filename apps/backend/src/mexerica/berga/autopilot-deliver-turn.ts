// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { systemSender } from '@/lib/agent/message-metadata'
import { AUTOPILOT_AUTO_SENDER_ID } from '@/lib/agent/message-system-sender'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { persistedMessageToUiMessage } from '@/routes/mcp/transcript'

import { auditEntry, isAcceptedPhaseFrame, safeAudit } from './autopilot-deliver-safety'
import { normalizeRuntimeError, raceDeadline } from './autopilot-gateway'

import type { SendClaim } from './autopilot-audit'
import type { AuditSink } from './autopilot-deliver-safety'
import type { AutopilotDeliveryMode, AutopilotSendResult } from './autopilot-store'
import type { Scope } from './proposal-store'
import type { AgentConversation, AgentMessage } from '@/lib/agent/db'
import type { AgentRunOutcome, TriggerRunParams } from '@/lib/agent/turn-runner'
import type { UIMessage } from 'ai'

export const AUTOPILOT_ASSISTED_SENDER_ID = 'berga-autopilot:assisted'
export { AUTOPILOT_AUTO_SENDER_ID } from '@/lib/agent/message-system-sender'

export type { AutopilotSendResult } from './autopilot-types'

export type TurnLaunchDeps = AuditSink & {
  acceptTimeoutMs: number
  hasDeliveredMessage: (userId: string, sessionId: string, messageId: string) => Promise<boolean>
  runTurn: (params: TriggerRunParams) => Promise<AgentRunOutcome>
  signToken: (userId: string, sessionId: string) => string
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

const sentOutcome = (mode: AutopilotDeliveryMode) =>
  mode === 'auto' ? 'sent_auto' : 'sent_assisted'

function receipt({ mode, messageId, replyText, claim }: TurnContext) {
  const acceptedSuggestion = mode === 'assisted' && replyText === claim.proposal.suggestedReply

  return { mode, messageId, acceptedSuggestion }
}

async function safeCompleteSend(ctx: TurnContext): Promise<void> {
  const { deps, scope, claim } = ctx

  try {
    await deps.completeSend(scope, claim.proposal._id, claim.sendLeaseId, receipt(ctx), deps.now())
  } catch (error) {
    logError('mexerica.berga.autopilot_complete_send_failed', error, {
      team_id: scope.teamId,
      proposal_id: claim.proposal._id,
    })
  }
}

async function safeReleaseSend(ctx: TurnContext): Promise<void> {
  const { deps, scope, claim } = ctx

  try {
    await deps.releaseSend(scope, claim.proposal._id, claim.sendLeaseId, 'open', deps.now())
  } catch (error) {
    logError('mexerica.berga.autopilot_release_send_failed', error, {
      team_id: scope.teamId,
      proposal_id: claim.proposal._id,
    })
  }
}

function watchTimedOutTurn(
  ctx: TurnContext,
  accepted: Promise<void>,
  runPromise: Promise<AgentRunOutcome>,
): void {
  const { deps, scope, claim, mode, replyText, messageId } = ctx
  const { proposal, sendLeaseId } = claim
  const settled = runPromise.then(
    () => 'settled' as const,
    () => 'settled' as const,
  )

  void Promise.race([accepted.then(() => 'accepted' as const), settled])
    .then(async (event) => {
      const persisted =
        event === 'accepted'
          ? true
          : await deps
              .hasDeliveredMessage(scope.userId, proposal.sessionId, messageId)
              .catch(() => false)

      if (persisted) {
        await deps.completeSend(scope, proposal._id, sendLeaseId, { messageId, mode }, deps.now())
        await safeAudit(
          deps,
          scope,
          auditEntry(proposal, mode, sentOutcome(mode), {
            detailCode: 'accepted_after_timeout',
            messageId,
            replyChars: replyText.length,
          }),
        )

        return
      }
      await deps.releaseSend(scope, proposal._id, sendLeaseId, 'open', deps.now())
      await safeAudit(
        deps,
        scope,
        auditEntry(proposal, mode, 'failed_delivery', {
          detailCode: 'timeout_not_delivered',
          messageId,
          replyChars: replyText.length,
        }),
      )
    })
    .catch((cleanupErr: unknown) => {
      logError('mexerica.berga.autopilot_timeout_cleanup_failed', cleanupErr, {
        team_id: scope.teamId,
        proposal_id: proposal._id,
      })
    })
}

async function settleFailedStart(
  ctx: TurnContext,
  accepted: Promise<void>,
  runPromise: Promise<AgentRunOutcome>,
  error: unknown,
): Promise<never> {
  const { deps, scope, claim, mode, replyText, messageId } = ctx
  const { proposal } = claim
  const normalized = normalizeRuntimeError(error) ?? error
  const timedOut = error instanceof AppError && error.code === 'berga_autopilot_timeout'

  if (timedOut) {
    watchTimedOutTurn(ctx, accepted, runPromise)
    await safeAudit(
      deps,
      scope,
      auditEntry(proposal, mode, 'timed_out', {
        detailCode: 'berga_autopilot_timeout',
        messageId,
        replyChars: replyText.length,
      }),
    )
    throw normalized
  }
  const persisted = await deps
    .hasDeliveredMessage(scope.userId, proposal.sessionId, messageId)
    .catch(() => false)

  if (persisted) {
    await safeCompleteSend(ctx)
    await safeAudit(
      deps,
      scope,
      auditEntry(proposal, mode, sentOutcome(mode), {
        detailCode: normalized instanceof AppError ? normalized.code : 'turn_failed_after_persist',
        messageId,
        replyChars: replyText.length,
      }),
    )
    throw normalized
  }
  await safeReleaseSend(ctx)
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
    metadata: systemSender(senderId, 'Berga Autopilot'),
    parts: [{ type: 'text', text: replyText }],
  }
  let resolveAccepted!: () => void
  const accepted = new Promise<void>((resolve) => {
    resolveAccepted = resolve
  })
  let runPromise: Promise<AgentRunOutcome>

  try {
    runPromise = deps.runTurn({
      userId: scope.userId,
      teamId: scope.teamId,
      sessionId: proposal.sessionId,
      nuphosToken: deps.signToken(scope.userId, proposal.sessionId),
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
  } catch (error) {
    releaseRun()
    await safeReleaseSend(ctx)
    const normalized = normalizeRuntimeError(error) ?? error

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
  // Sole lifecycle owner for the exclusive session lock: always releases once runPromise settles.
  void runPromise
    .catch((error: unknown) => {
      logError('mexerica.berga.autopilot_turn_failed', error, {
        team_id: scope.teamId,
        proposal_id: proposal._id,
        session_id: proposal.sessionId,
      })
    })
    .finally(releaseRun)
  const runSettled = runPromise.then(async (outcome) => {
    if (outcome.status === 'failed') throw new Error('Autopilot turn failed before acceptance.')
    const delivered = await deps
      .hasDeliveredMessage(scope.userId, proposal.sessionId, messageId)
      .catch(() => false)

    if (!delivered) throw new Error('Autopilot turn ended without delivering reply.')
  })

  runSettled.catch(() => {
    /* observed via raceDeadline or background runPromise handler */
  })
  try {
    await raceDeadline(() => Promise.race([accepted, runSettled]), deps.acceptTimeoutMs)
  } catch (error) {
    return settleFailedStart(ctx, accepted, runPromise, error)
  }
  const sentAt = deps.now()

  await deps.completeSend(scope, proposal._id, sendLeaseId, receipt(ctx), sentAt)
  await safeAudit(
    deps,
    scope,
    auditEntry(proposal, mode, sentOutcome(mode), {
      messageId,
      replyChars: replyText.length,
    }),
  )

  return {
    ok: true,
    id: proposal._id,
    sessionId: proposal.sessionId,
    messageId,
    sentAt: sentAt.toISOString(),
    mode,
  }
}
