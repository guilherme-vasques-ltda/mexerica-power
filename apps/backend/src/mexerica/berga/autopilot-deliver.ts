// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { agentMessages, getConversationWithMessages } from '@/lib/agent/db'
import { hasPendingUserMessage } from '@/lib/agent/pending-messages'
import { TURN_HISTORY_TAIL } from '@/lib/agent/turn-history'
import { turnRunner } from '@/lib/agent/turn-runner'
import { AppError } from '@/lib/errors'
import { signNuphosToken } from '@/lib/identity'

import {
  claimAutopilotSend,
  completeAutopilotSend,
  recordAutopilotAudit,
  releaseAutopilotSend,
} from './autopilot-audit'
import { consumeAutoAuthorization, verifyAutoAuthorization } from './autopilot-auto-policy'
import {
  busyRefusal,
  conversationRefusal,
  inspectDeliverySafety,
  MAX_REPLY_CHARS,
  normalizeReplyText,
  recheckAutoDeliveryAllowed,
  refuseClaimed,
  rejectDuplicate,
  staleRefusal,
  unavailableRefusal,
} from './autopilot-deliver-safety'
import {
  AUTOPILOT_ASSISTED_SENDER_ID,
  AUTOPILOT_AUTO_SENDER_ID,
  startClaimedTurn,
} from './autopilot-deliver-turn'
import { buildExcerpt } from './autopilot-excerpt'
import { defaultGateDeps } from './autopilot-gate'

import type { SendClaim } from './autopilot-audit'
import type { AutoAuthorization } from './autopilot-auto-policy'
import type { SafetyRefusal } from './autopilot-deliver-safety'
import type { AutopilotSendResult, TurnLaunchDeps } from './autopilot-deliver-turn'
import type { GateDeps } from './autopilot-gate'
import type { AutopilotDeliveryMode, AutopilotProposalDoc } from './autopilot-store'
import type { Scope } from './proposal-store'
import type { AgentConversation, AgentMessage } from '@/lib/agent/db'

export { AUTOPILOT_ASSISTED_SENDER_ID, AUTOPILOT_AUTO_SENDER_ID, MAX_REPLY_CHARS }
export type { AutopilotSendResult }

const ACCEPT_TIMEOUT_MS = 20_000
const RECENT_TAIL = 6

export const autopilotMessageId = (proposalId: string): string => `berga-autopilot-${proposalId}`

export type DeliverDeps = TurnLaunchDeps & {
  gate: Partial<GateDeps>
  claimSend: (scope: Scope, id: string, now: Date) => Promise<SendClaim>
  claimSessionRun: (userId: string, sessionId: string) => Promise<(() => void) | null>
  readHistory: (
    scope: Scope,
    sessionId: string,
  ) => Promise<{ conversation: AgentConversation; messages: AgentMessage[] } | null>
  recheckAutoAllowed: (
    scope: Scope,
    proposal: AutopilotProposalDoc,
    now: Date,
  ) => Promise<SafetyRefusal | null>
}

async function liveHasDeliveredMessage(
  userId: string,
  sessionId: string,
  messageId: string,
): Promise<boolean> {
  if (await hasPendingUserMessage(userId, sessionId, messageId)) return true
  const existing = await agentMessages().findOne(
    { sessionId, userId, messageId },
    { projection: { _id: 1 } },
  )

  return existing !== null
}

const defaultDeliverDeps: DeliverDeps = {
  now: () => new Date(),
  acceptTimeoutMs: ACCEPT_TIMEOUT_MS,
  gate: {},
  claimSend: claimAutopilotSend,
  completeSend: completeAutopilotSend,
  releaseSend: releaseAutopilotSend,
  recordAudit: recordAutopilotAudit,
  hasDeliveredMessage: liveHasDeliveredMessage,
  claimSessionRun: (userId, sessionId) => turnRunner.claimAgentRunForSession(userId, sessionId),
  readHistory: (scope, sessionId) =>
    getConversationWithMessages(sessionId, scope.userId, scope.teamId, { tail: TURN_HISTORY_TAIL }),
  recheckAutoAllowed: recheckAutoDeliveryAllowed,
  runTurn: (params) => turnRunner.runAgentForTrigger(params),
  signToken: (userId) => signNuphosToken(userId, 8 * 60 * 60),
}

async function acquireSessionRun(
  deps: DeliverDeps,
  scope: Scope,
  sessionId: string,
): Promise<{ ok: true; release: () => void } | SafetyRefusal> {
  try {
    const release = await deps.claimSessionRun(scope.userId, sessionId)

    return release ? { ok: true, release } : busyRefusal()
  } catch (error) {
    const busy =
      error instanceof AppError &&
      (error.status === 409 ||
        error.code === 'runtime_moving' ||
        error.code === 'conversation_busy')

    if (busy) return busyRefusal(error.message)
    if (error instanceof AppError)
      return { ok: false, outcome: 'refused_unavailable', markStale: false, error }

    return unavailableRefusal()
  }
}

type HistoryCheck =
  | { ok: true; history: { conversation: AgentConversation; messages: AgentMessage[] } }
  | { ok: false; duplicate: true }
  | SafetyRefusal

async function verifyClaimedHistory(input: {
  deps: DeliverDeps
  scope: Scope
  claim: SendClaim
  mode: AutopilotDeliveryMode
  messageId: string
  gate: GateDeps
}): Promise<HistoryCheck> {
  const { deps, scope, claim, messageId, gate } = input
  const { proposal } = claim
  const postCheck = await inspectDeliverySafety(scope, proposal, gate)

  if (!postCheck.ok) return postCheck
  const history = await deps.readHistory(scope, proposal.sessionId)

  if (!history || history.conversation.archivedAt)
    return staleRefusal('This task is no longer available.')
  if (
    history.messages.some((message) => message.messageId === messageId) ||
    (await deps.hasDeliveredMessage(scope.userId, proposal.sessionId, messageId))
  )
    return { ok: false, duplicate: true }
  // History can already reflect sharing or activity that changed after the post-claim check.
  const refusal = conversationRefusal(history.conversation, scope, proposal, postCheck.links)

  if (refusal) return refusal
  if (
    buildExcerpt(history.messages.slice(-RECENT_TAIL), scope.userId)?.lastHumanMessageId !==
    proposal.lastHumanMessageId
  )
    return staleRefusal('This task has newer activity.')
  if (input.mode === 'auto') {
    const autoRefusal = await deps.recheckAutoAllowed(scope, proposal, deps.now())

    if (autoRefusal) return autoRefusal
  }

  return { ok: true, history }
}

function consumeClaimedAutoGrant(input: {
  mode: AutopilotDeliveryMode
  authorization: AutoAuthorization | undefined
  scope: Scope
  proposal: SendClaim['proposal']
  replyText: string
  now: Date
}): SafetyRefusal | null {
  if (input.mode !== 'auto') return null
  try {
    const { _id: proposalId, sessionId, lastHumanMessageId, reasonCode } = input.proposal

    consumeAutoAuthorization(
      input.authorization,
      {
        scope: input.scope,
        proposalId,
        sessionId,
        lastHumanMessageId,
        reasonCode,
        replyText: input.replyText,
      },
      input.now,
    )

    return null
  } catch (error) {
    const fallback = new AppError(
      403,
      'berga_autopilot_auto_unauthorized',
      'Autonomous reply unauthorized.',
    )

    return {
      ok: false,
      outcome: 'refused_policy',
      markStale: false,
      error: error instanceof AppError ? error : fallback,
    }
  }
}

/**
 * Exclusive, idempotent, zero-enqueue delivery of one approved (or bounded-auto) autopilot reply.
 * Refuses immediately if the task is busy, queued, uncertain, no longer private, Full Access, or changed.
 */
export async function deliverAutopilotReply(
  scope: Scope,
  proposalId: string,
  input: {
    reply?: string
    locale?: string
    mode?: AutopilotDeliveryMode
    authorization?: AutoAuthorization
  } = {},
  overrides: Partial<DeliverDeps> = {},
): Promise<AutopilotSendResult> {
  const deps: DeliverDeps = { ...defaultDeliverDeps, ...overrides }
  const gate: GateDeps = { ...defaultGateDeps, ...deps.gate, now: deps.now }
  const mode: AutopilotDeliveryMode = input.mode ?? 'assisted'

  if (mode === 'auto')
    verifyAutoAuthorization(input.authorization, { scope, proposalId }, deps.now())
  if (input.reply !== undefined) normalizeReplyText(input.reply, undefined)
  const claim = await deps.claimSend(scope, proposalId, deps.now())
  const { proposal, sendLeaseId } = claim
  let releaseRun: (() => void) | undefined
  let settled = false
  const refuse = (refusal: SafetyRefusal) => {
    settled = true

    return refuseClaimed(deps, scope, claim, mode, refusal)
  }

  try {
    const replyText = normalizeReplyText(input.reply, proposal.suggestedReply)
    const authRefusal = consumeClaimedAutoGrant({
      mode,
      authorization: input.authorization,
      scope,
      proposal,
      replyText,
      now: deps.now(),
    })

    if (authRefusal) return await refuse(authRefusal)
    const messageId = autopilotMessageId(proposal._id)

    if (await deps.hasDeliveredMessage(scope.userId, proposal.sessionId, messageId)) {
      settled = true

      return await rejectDuplicate(deps, scope, claim, mode, messageId)
    }
    const preCheck = await inspectDeliverySafety(scope, proposal, gate)

    if (!preCheck.ok) return await refuse(preCheck)
    const acquired = await acquireSessionRun(deps, scope, proposal.sessionId)

    if (!acquired.ok) return await refuse(acquired)
    releaseRun = acquired.release
    const verified = await verifyClaimedHistory({ deps, scope, claim, mode, messageId, gate })

    if (!verified.ok) {
      releaseRun()
      releaseRun = undefined
      if ('duplicate' in verified) {
        settled = true

        return await rejectDuplicate(deps, scope, claim, mode, messageId)
      }

      return await refuse(verified)
    }
    settled = true

    return await startClaimedTurn(
      { deps, scope, claim, mode, replyText, messageId, locale: input.locale, releaseRun },
      verified.history,
    )
  } catch (error) {
    if (!settled) {
      releaseRun?.()
      await deps.releaseSend(scope, proposal._id, sendLeaseId, 'open', deps.now()).catch(() => {
        /* best-effort release on unexpected pre-launch failure */
      })
    }
    throw error
  }
}
