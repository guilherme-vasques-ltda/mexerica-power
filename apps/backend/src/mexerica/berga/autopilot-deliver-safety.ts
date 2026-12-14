// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { isShuttingDown } from '@/lib/lifecycle'
import { logError } from '@/lib/observability'

import { privateAppTask } from '../internal-audience'

import { autoQuestionRefusal, evaluateAutoEligibility } from './autopilot-auto-policy'
import { buildExcerpt } from './autopilot-excerpt'
import { messageText } from './history-parts'
import { isBaseEligible } from './autopilot-gate'
import { readAutopilotSettingsDoc } from './autopilot-settings'
import { inQuietHours } from './brief-policy'
import { readPreferences } from './brief-store'

import type { AutopilotAuditOutcome, RecordAutopilotAuditInput, SendClaim } from './autopilot-audit'
import type { GateDeps } from './autopilot-gate'
import type { AutopilotDeliveryMode, AutopilotProposalDoc } from './autopilot-store'
import type { Scope } from './proposal-store'
import type { AgentConversation } from '@/lib/agent/db'
import type { AgentMessage } from '@/lib/agent/db/shared'
import type { UIMessage } from 'ai'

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

export const busyRefusal = (detail = 'This task is busy or has queued messages.') =>
  makeRefusal('refused_busy', false, new AppError(409, 'berga_autopilot_busy', detail))

export const unavailableRefusal = () =>
  makeRefusal(
    'refused_unavailable',
    false,
    new AppError(
      503,
      'berga_autopilot_unavailable',
      'Could not confirm this task is idle right now.',
    ),
  )

export const privacyRefusal = () =>
  makeRefusal(
    'refused_privacy',
    true,
    new AppError(
      409,
      'berga_autopilot_privacy_changed',
      'This task is no longer private or has Full Access enabled.',
    ),
  )

export const staleRefusal = (detail = 'This task changed since the diagnostic check.') =>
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
    receipt: { messageId: string; mode: AutopilotDeliveryMode },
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
  if (!isBaseEligible(row, scope, links) || row.lastActiveAt > proposal.analyzedAt)
    return staleRefusal()
}

/** In `auto` mode, refuses when the agent's last message asks for something risky. */
function riskyQuestionRefusal(messages: AgentMessage[]): SafetyRefusal | undefined {
  const last = messages.at(-1)
  const question =
    last?.role === 'assistant'
      ? messageText({ id: last.messageId, role: last.role, parts: last.parts } as UIMessage)
      : ''

  if (!autoQuestionRefusal(question)) return
  return makeRefusal(
    'refused_policy',
    false,
    new AppError(
      403,
      'berga_autopilot_auto_unauthorized',
      'The task is waiting on a request that needs the person.',
    ),
  )
}

/** Verifies the target task is still private, non-Full-Access, idle, unqueued and unchanged. */
export async function inspectDeliverySafety(
  scope: Scope,
  proposal: AutopilotProposalDoc,
  gate: GateDeps,
  mode: AutopilotDeliveryMode = 'assisted',
): Promise<{ ok: true; links: Set<string> } | SafetyRefusal> {
  const row = await gate.findConversation(scope, proposal.sessionId)

  if (!row || row.archivedAt) return staleRefusal('This task is no longer available.')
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

  if (parsed?.lastHumanMessageId !== proposal.lastHumanMessageId)
    return staleRefusal('This task has newer activity.')
  const risky = mode === 'auto' ? riskyQuestionRefusal(messages) : undefined

  if (risky) return risky

  return { ok: true, links }
}

const policyError = (status: 403 | 409, code: string, message: string) =>
  makeRefusal('refused_policy', false, new AppError(status, code, message))

function hasActiveAutoConsent(
  settings: Awaited<ReturnType<typeof readAutopilotSettingsDoc>>,
  brief: Awaited<ReturnType<typeof readPreferences>>,
  now: Date,
): settings is NonNullable<typeof settings> & { autonomousEnabledAt: Date } {
  return Boolean(
    settings?.scheduleEnabled &&
    !settings.paused &&
    settings.autonomousEnabled &&
    settings.autonomousEnabledAt &&
    !brief.preferences.focus &&
    !inQuietHours(brief.preferences, now),
  )
}

/**
 * Final pre-launch check for `auto` mode after acquiring the session lock: ensures the kill-switch,
 * global flag, quiet hours, Focus mode, consent timestamp, and hard eligibility still hold.
 */
export async function recheckAutoDeliveryAllowed(
  scope: Scope,
  proposal: AutopilotProposalDoc,
  now: Date,
  consentAtMs: number,
): Promise<SafetyRefusal | null> {
  const paused = () =>
    policyError(
      409,
      'berga_autopilot_auto_paused',
      'Bounded autonomous replies are no longer active.',
    )

  if (!config.mexericaBergaAutopilot.autonomousEnabled || isShuttingDown()) return paused()
  const [settings, brief] = await Promise.all([
    readAutopilotSettingsDoc(scope),
    readPreferences(scope),
  ])

  if (
    !hasActiveAutoConsent(settings, brief, now) ||
    settings.autonomousEnabledAt.getTime() !== consentAtMs
  )
    return paused()
  const eligible = evaluateAutoEligibility(proposal, settings.autonomousEnabledAt, {
    allowClaimedSending: true,
  })

  return eligible.ok
    ? null
    : policyError(
        403,
        'berga_autopilot_auto_unauthorized',
        'Proposal is not eligible for autonomous reply.',
      )
}
