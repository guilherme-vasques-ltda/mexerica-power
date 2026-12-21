// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { isShuttingDown } from '@/lib/lifecycle'
import { logError } from '@/lib/observability'

import { hasRecentAutoSend, recordAutopilotAudit } from './autopilot-audit'
import {
  CONSECUTIVE_BLOCK_THRESHOLD,
  countConsecutiveAutoNudges,
} from './autopilot-block-threshold'
import { evaluateAutoEligibility, issueAutoAuthorization } from './autopilot-auto-policy'
import { deliverAutopilotReply } from './autopilot-deliver'
import {
  DEFAULT_COOLDOWN_MINUTES,
  normalizeAutopilotScope,
  readAutopilotSettingsDoc,
  recordAutoSendSuccess,
  refundAutoSendSlot,
  reserveAutoSendSlot,
} from './autopilot-settings'
import { autopilotProposals } from './autopilot-store'
import { inQuietHours, localDay, MINUTE } from './brief-policy'
import { readPreferences } from './brief-store'

import type { AutopilotAuditOutcome, RecordAutopilotAuditInput } from './autopilot-audit'
import type { AutoAuthorization } from './autopilot-auto-policy'
import type { AutopilotSendResult } from './autopilot-deliver'
import type { AutopilotSettingsDoc } from './autopilot-settings'
import type { AutopilotProposalDoc } from './autopilot-store'
import type { BriefPreferences } from './brief-policy'
import type { Scope } from './proposal-store'

export const MAX_AUTO_SENDS_PER_TICK = 2

const REFUNDABLE_CODES = new Set([
  'berga_autopilot_busy',
  'berga_autopilot_stale',
  'berga_autopilot_privacy_changed',
  'berga_autopilot_unavailable',
  'berga_autopilot_already_sent',
  'berga_autopilot_sending',
  'berga_autopilot_closed',
  'berga_autopilot_not_sendable',
  'berga_autopilot_auto_unauthorized',
  'berga_autopilot_auto_paused',
  'berga_autopilot_todo_login_required',
])

export type AutoNudgeResult = {
  sent: number
  refused: number
}

export type AutoNudgeDeps = {
  now: () => Date
  isShuttingDown: () => boolean
  autoFlagEnabled: () => boolean
  readSettings: (scope: Scope) => Promise<AutopilotSettingsDoc | null>
  readBriefPrefs: (scope: Scope) => Promise<BriefPreferences>
  findProposal: (scope: Scope, id: string) => Promise<AutopilotProposalDoc | null>
  hasRecentAutoSend: (scope: Scope, sessionId: string, since: Date) => Promise<boolean>
  consecutiveSameReasonCount: (
    scope: Scope,
    sessionId: string,
    reasonCode: AutopilotProposalDoc['reasonCode'],
    lastHumanMessageId: string,
  ) => Promise<number>
  reserveAutoSlot: (
    scope: Scope,
    day: string,
    expectedAutonomousEnabledAt: Date,
    now: Date,
  ) => Promise<boolean>
  recordAutoSuccess: (scope: Scope, now: Date) => Promise<void>
  refundAutoSlot: (scope: Scope, day: string, now: Date) => Promise<void>
  recordAudit: (scope: Scope, input: RecordAutopilotAuditInput, now: Date) => Promise<void>
  deliver: (
    scope: Scope,
    proposalId: string,
    input: { reply: string; locale: string; mode: 'auto'; authorization: AutoAuthorization },
  ) => Promise<AutopilotSendResult>
}

const defaultAutoDeps: AutoNudgeDeps = {
  now: () => new Date(),
  isShuttingDown,
  autoFlagEnabled: () => config.mexericaBergaAutopilot.autonomousEnabled,
  readSettings: readAutopilotSettingsDoc,
  readBriefPrefs: async (scope) => (await readPreferences(scope)).preferences,
  findProposal: (scope, id) =>
    autopilotProposals().findOne({ _id: id, teamId: scope.teamId, userId: scope.userId }),
  hasRecentAutoSend,
  consecutiveSameReasonCount: countConsecutiveAutoNudges,
  reserveAutoSlot: reserveAutoSendSlot,
  recordAutoSuccess: recordAutoSendSuccess,
  refundAutoSlot: refundAutoSendSlot,
  recordAudit: recordAutopilotAudit,
  deliver: (scope, proposalId, input) => deliverAutopilotReply(scope, proposalId, input),
}

async function auditAutoRefusal(
  deps: AutoNudgeDeps,
  scope: Scope,
  proposal: AutopilotProposalDoc,
  outcome: AutopilotAuditOutcome,
  detailCode: string,
): Promise<void> {
  await deps
    .recordAudit(
      scope,
      {
        proposalId: proposal._id,
        sessionId: proposal.sessionId,
        lastHumanMessageId: proposal.lastHumanMessageId,
        taskTitle: proposal.taskTitle,
        mode: 'auto',
        outcome,
        reasonCode: proposal.reasonCode,
        detailCode,
      },
      deps.now(),
    )
    .catch((error: unknown) => {
      logError('mexerica.berga.autopilot_auto_audit_failed', error, {
        team_id: scope.teamId,
        proposal_id: proposal._id,
      })
    })
}

async function canContinueAuto(
  deps: AutoNudgeDeps,
  scope: Scope,
): Promise<{ settings: AutopilotSettingsDoc; briefPrefs: BriefPreferences; now: Date } | null> {
  if (!deps.autoFlagEnabled() || deps.isShuttingDown()) return null
  const [settings, briefPrefs] = await Promise.all([
    deps.readSettings(scope),
    deps.readBriefPrefs(scope),
  ])
  const now = deps.now()

  if (
    !settings?.scheduleEnabled ||
    settings.paused ||
    !settings.autonomousEnabled ||
    !settings.autonomousEnabledAt
  ) {
    return null
  }
  if (briefPrefs.focus || inQuietHours(briefPrefs, now)) return null

  return { settings, briefPrefs, now }
}

function isRefundableRefusal(error: unknown): boolean {
  return error instanceof AppError && REFUNDABLE_CODES.has(error.code)
}

type AttemptOutcome = 'sent' | 'refused' | 'stop' | 'skip'

async function attemptProposal(
  deps: AutoNudgeDeps,
  scope: Scope,
  proposalId: string,
  locale: string,
): Promise<AttemptOutcome> {
  const gate = await canContinueAuto(deps, scope)

  if (!gate) return 'stop'
  const { settings, briefPrefs, now } = gate
  const proposal = await deps.findProposal(scope, proposalId)

  if (proposal?.status !== 'open' || proposal.verdict !== 'nudge') return 'skip'
  const eligible = evaluateAutoEligibility(proposal, settings.autonomousEnabledAt, { locale })

  if (!eligible.ok) {
    await auditAutoRefusal(deps, scope, proposal, 'refused_policy', eligible.code)

    return 'refused'
  }
  const cooldownMs = (settings.cooldownMinutes ?? DEFAULT_COOLDOWN_MINUTES) * MINUTE
  const recent = await deps.hasRecentAutoSend(
    scope,
    proposal.sessionId,
    new Date(now.getTime() - cooldownMs),
  )

  if (recent) {
    await auditAutoRefusal(deps, scope, proposal, 'refused_cooldown', 'cooldown_active')

    return 'refused'
  }
  const repeated = await deps.consecutiveSameReasonCount(
    scope,
    proposal.sessionId,
    proposal.reasonCode,
    proposal.lastHumanMessageId,
  )

  if (repeated >= CONSECUTIVE_BLOCK_THRESHOLD) {
    await auditAutoRefusal(deps, scope, proposal, 'refused_policy', 'repeated_block_threshold')

    return 'refused'
  }
  const day = localDay(now, briefPrefs.timeZone)
  const consentedAt = settings.autonomousEnabledAt

  if (!consentedAt) return 'stop'
  const reserved = await deps.reserveAutoSlot(scope, day, consentedAt, now)

  if (!reserved) {
    await auditAutoRefusal(deps, scope, proposal, 'refused_budget', 'daily_auto_limit')

    return 'stop'
  }
  const authorization = issueAutoAuthorization(
    {
      scope,
      proposalId: proposal._id,
      sessionId: proposal.sessionId,
      lastHumanMessageId: proposal.lastHumanMessageId,
      reasonCode: proposal.reasonCode as 'awaiting_confirmation' | 'transient_failure',
      replyText: eligible.reply,
      consentAt: consentedAt,
    },
    now,
  )

  try {
    await deps.deliver(scope, proposal._id, {
      reply: eligible.reply,
      locale,
      mode: 'auto',
      authorization,
    })
    await deps.recordAutoSuccess(scope, deps.now()).catch((stampErr: unknown) => {
      logError('mexerica.berga.autopilot_auto_stamp_failed', stampErr, {
        team_id: scope.teamId,
        proposal_id: proposal._id,
      })
    })

    return 'sent'
  } catch (error) {
    if (isRefundableRefusal(error)) {
      await deps.refundAutoSlot(scope, day, deps.now()).catch((refundErr: unknown) => {
        logError('mexerica.berga.autopilot_auto_refund_failed', refundErr, {
          team_id: scope.teamId,
          proposal_id: proposal._id,
        })
      })
    } else {
      logError('mexerica.berga.autopilot_auto_send_failed', error, {
        team_id: scope.teamId,
        proposal_id: proposal._id,
        session_id: proposal.sessionId,
      })
    }

    return 'refused'
  }
}

/**
 * Evaluates newly created proposals from a scheduled scan against hard server policy,
 * fresh kill-switch state, per-task cooldown, and atomic daily auto-send caps, then issues
 * a single-use scoped authorization for each eligible reply.
 */
export async function runAutonomousNudges(
  scope: Scope,
  proposalIds: string[],
  locale: string,
  overrides: Partial<AutoNudgeDeps> = {},
): Promise<AutoNudgeResult> {
  if (!proposalIds.length) return { sent: 0, refused: 0 }
  const deps: AutoNudgeDeps = { ...defaultAutoDeps, ...overrides }
  const normalized = normalizeAutopilotScope(scope)
  let sent = 0
  let refused = 0

  for (const proposalId of proposalIds) {
    if (sent >= MAX_AUTO_SENDS_PER_TICK) break
    const outcome = await attemptProposal(deps, normalized, proposalId, locale)

    if (outcome === 'stop') break
    if (outcome === 'sent') sent += 1
    else if (outcome === 'refused') refused += 1
  }

  return { sent, refused }
}
