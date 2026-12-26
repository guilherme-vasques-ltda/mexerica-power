// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { privateAppTask } from '../internal-audience'

import { autoDeliveryRefusal, autoQuestionRefusal } from './autopilot-auto-question'
import { directorHabit } from './director-habit'
import { buildExcerpt } from './autopilot-excerpt'
import { isBaseEligible } from './autopilot-gate'

import type { AutopilotAuditOutcome, RecordAutopilotAuditInput, SendClaim } from './autopilot-audit'
import type { GateDeps } from './autopilot-gate'
import type { AutopilotDeliveryMode, AutopilotProposalDoc } from './autopilot-store'
import type { Scope } from './proposal-store'
import type { AgentConversation } from '@/lib/agent/db'

export const MAX_REPLY_CHARS = 500

export type SafetyRefusal = {
  ok: false
  outcome: AutopilotAuditOutcome
  markStale: boolean
  error: AppError
}

const makeRefusal = (
  outcome: AutopilotAuditOutcome,
  markStale: boolean,
  error: AppError,
): SafetyRefusal => ({ ok: false, outcome, markStale, error })

export const busyRefusal = (detail = 'This job is busy or has queued messages.') =>
  makeRefusal('refused_busy', false, new AppError(409, 'berga_autopilot_busy', detail))

export const unavailableRefusal = () =>
  makeRefusal(
    'refused_unavailable',
    false,
    new AppError(
      503,
      'berga_autopilot_unavailable',
      'Could not confirm this job is idle right now.',
    ),
  )

export const privacyRefusal = () =>
  makeRefusal(
    'refused_privacy',
    true,
    new AppError(
      409,
      'berga_autopilot_privacy_changed',
      'This job is no longer private or has Full Access enabled.',
    ),
  )

export const staleRefusal = (detail = 'This job changed since the diagnostic check.') =>
  makeRefusal('refused_stale', true, new AppError(409, 'berga_autopilot_stale', detail))

export function normalizeReplyText(
  reply: string | undefined,
  fallback: string | undefined,
): string {
  const raw = reply ?? fallback

  if (typeof raw !== 'string' || raw.includes('\0'))
    throw new AppError(400, 'berga_autopilot_invalid_reply', 'Enter a valid reply to send.')
  const trimmed = raw.trim()

  if (!trimmed || trimmed.length > MAX_REPLY_CHARS)
    throw new AppError(400, 'berga_autopilot_invalid_reply', 'Reply must be 1 to 500 characters.')

  return trimmed
}

export function isAcceptedPhaseFrame(frame: string): boolean {
  if (!frame.startsWith('data: ')) return false
  try {
    const parsed = JSON.parse(frame.slice('data: '.length).trimEnd()) as {
      type?: unknown
      phase?: unknown
    }

    return parsed.type === 'phase' && parsed.phase === 'connecting-model'
  } catch {
    return false
  }
}

export function auditEntry(
  proposal: AutopilotProposalDoc,
  mode: AutopilotDeliveryMode,
  outcome: AutopilotAuditOutcome,
  extra: { detailCode?: string; messageId?: string; replyChars?: number } = {},
): RecordAutopilotAuditInput {
  return {
    proposalId: proposal._id,
    sessionId: proposal.sessionId,
    lastHumanMessageId: proposal.lastHumanMessageId,
    taskTitle: proposal.taskTitle,
    mode,
    outcome,
    reasonCode: proposal.reasonCode,
    ...extra,
  }
}

export type AuditSink = {
  now: () => Date
  completeSend: (
    scope: Scope,
    id: string,
    leaseId: string,
    receipt: { messageId: string; mode: AutopilotDeliveryMode; acceptedSuggestion?: boolean },
    now: Date,
  ) => Promise<boolean>
  releaseSend: (
    scope: Scope,
    id: string,
    leaseId: string,
    nextStatus: 'open' | 'stale',
    now: Date,
  ) => Promise<void>
  recordAudit: (scope: Scope, input: RecordAutopilotAuditInput, now: Date) => Promise<void>
}

export async function safeAudit(sink: AuditSink, scope: Scope, input: RecordAutopilotAuditInput) {
  await sink.recordAudit(scope, input, sink.now()).catch((error: unknown) => {
    logError('mexerica.berga.autopilot_audit_failed', error, {
      team_id: scope.teamId,
      proposal_id: input.proposalId,
    })
  })
}

export async function refuseClaimed(
  sink: AuditSink,
  scope: Scope,
  claim: SendClaim,
  mode: AutopilotDeliveryMode,
  refusal: SafetyRefusal,
): Promise<never> {
  await sink.releaseSend(
    scope,
    claim.proposal._id,
    claim.sendLeaseId,
    refusal.markStale ? 'stale' : 'open',
    sink.now(),
  )
  await safeAudit(
    sink,
    scope,
    auditEntry(claim.proposal, mode, refusal.outcome, { detailCode: refusal.error.code }),
  )
  throw refusal.error
}

export async function rejectDuplicate(
  sink: AuditSink,
  scope: Scope,
  claim: SendClaim,
  mode: AutopilotDeliveryMode,
  messageId: string,
): Promise<never> {
  const { proposal, sendLeaseId } = claim

  await sink.completeSend(scope, proposal._id, sendLeaseId, { messageId, mode }, sink.now())
  await safeAudit(
    sink,
    scope,
    auditEntry(proposal, mode, 'refused_duplicate', {
      detailCode: 'berga_autopilot_already_sent',
      messageId,
    }),
  )
  throw new AppError(
    409,
    'berga_autopilot_already_sent',
    'A reply was already sent for this proposal.',
  )
}

export function conversationRefusal(
  row: AgentConversation,
  scope: Scope,
  proposal: AutopilotProposalDoc,
  links: Set<string>,
): SafetyRefusal | undefined {
  if (!privateAppTask(row, { ...scope, sessionId: proposal.sessionId }, links))
    return privacyRefusal()
  if (row.mexericaProjectId !== proposal.projectId) return staleRefusal()
  if (!isBaseEligible(row, scope, links) || row.lastActiveAt > proposal.analyzedAt)
    return staleRefusal()
}

/** Verifies the target task is still private, non-Full-Access, idle, unqueued and unchanged. */
export async function inspectDeliverySafety(
  scope: Scope,
  proposal: AutopilotProposalDoc,
  gate: GateDeps,
  mode: AutopilotDeliveryMode = 'assisted',
): Promise<{ ok: true; links: Set<string> } | SafetyRefusal> {
  const row = await gate.findConversation(scope, proposal.sessionId)

  if (!row || row.archivedAt) return staleRefusal('This job is no longer available.')
  let links: Set<string>
  let runStates: Awaited<ReturnType<GateDeps['activeRuns']>>
  let fullAccess: boolean
  let queue: Awaited<ReturnType<GateDeps['queueState']>>

  try {
    ;[links, runStates, fullAccess, queue] = await Promise.all([
      gate.externalLinks([proposal.sessionId]),
      gate.activeRuns([{ userId: scope.userId, sessionId: proposal.sessionId }]),
      gate.hasFullAccess(proposal.sessionId, scope.userId),
      gate.queueState(scope.userId, proposal.sessionId),
    ])
  } catch {
    return unavailableRefusal()
  }
  if (fullAccess) return privacyRefusal()
  const refusal = conversationRefusal(row, scope, proposal, links)

  if (refusal) return refusal
  if (runStates[0] === 'busy' || queue === 'busy') return busyRefusal()
  if (runStates[0] !== 'idle' || queue !== 'idle') return unavailableRefusal()
  const messages = await gate.readRecentMessages(scope.userId, proposal.sessionId)
  const parsed = buildExcerpt(messages, scope.userId)

  if (proposal.habitKey && directorHabit(row, messages) !== proposal.habitKey) return staleRefusal()
  if (parsed?.lastHumanMessageId !== proposal.lastHumanMessageId)
    return staleRefusal('This job has newer activity.')

  if (mode === 'auto') {
    const owner = parsed.excerpt.findLast((line) => line.role === 'user')
    const retry = proposal.reasonCode === 'transient_failure'
    const cause = parsed.interruption.reason

    if (
      !owner ||
      autoQuestionRefusal(owner.text) ||
      (proposal.directorWake &&
        retry &&
        !['timeout', 'connection-lost', 'runtime-restarted', 'rate-limited'].includes(cause ?? ''))
    )
      return makeRefusal(
        'refused_policy',
        false,
        new AppError(
          403,
          'berga_autopilot_auto_unauthorized',
          'The original request needs review.',
        ),
      )
  }
  const risky = await autoDeliveryRefusal(gate, scope, proposal.sessionId, messages, mode)

  return risky ?? { ok: true, links }
}
