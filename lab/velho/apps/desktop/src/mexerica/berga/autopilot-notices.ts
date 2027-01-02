// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../i18n'

import { pausedText } from './autopilot-guard-texts'
import { BergaError } from './client'
import { shortTime } from './labels'

import type {
  AutopilotAuditOutcome,
  AutopilotDiagnoseResult,
  AutopilotRule,
  AutopilotRuleDecision,
  AutopilotSettings,
} from './contract'

export type AutopilotNotice = { kind: 'info' | 'success' | 'error'; text: string }

function partialDiagnoseText(succeeded: number, created: number, failed: number): string {
  if (created > 0) {
    return succeeded === 1
      ? t('Checked 1 task · {created} to review ({failed} failed)', { created, failed })
      : t('Checked {checked} tasks · {created} to review ({failed} failed)', {
          checked: succeeded,
          created,
          failed,
        })
  }

  return succeeded === 1
    ? t('Checked 1 task · nothing needs attention ({failed} failed)', { failed })
    : t('Checked {checked} tasks · nothing needs attention ({failed} failed)', {
        checked: succeeded,
        failed,
      })
}

export function diagnoseSuccessNotice(result: AutopilotDiagnoseResult): AutopilotNotice {
  if (result.checked === 0) {
    return {
      kind: 'info',
      text:
        result.proposals.length > 0
          ? t('No new stalled private tasks found.')
          : t('No stalled private tasks found.'),
    }
  }
  const succeeded = Math.max(0, result.checked - result.failed)

  if (succeeded === 0) return { kind: 'error', text: t('Could not check stalled tasks.') }
  if (result.failed > 0)
    return { kind: 'info', text: partialDiagnoseText(succeeded, result.created, result.failed) }
  if (result.created > 0) {
    return {
      kind: 'success',
      text:
        succeeded === 1
          ? t('Checked 1 task · {created} to review', { created: result.created })
          : t('Checked {checked} tasks · {created} to review', {
              checked: succeeded,
              created: result.created,
            }),
    }
  }

  return {
    kind: 'info',
    text:
      succeeded === 1
        ? t('Checked 1 task · nothing needs attention')
        : t('Checked {checked} tasks · nothing needs attention', { checked: succeeded }),
  }
}

export function diagnoseErrorNotice(error: unknown): AutopilotNotice {
  if (error instanceof BergaError && error.status === 409) {
    if (error.code === 'berga_runtime_offline')
      return { kind: 'info', text: t('The computer running Berga is offline.') }
    if (error.code === 'berga_runtime_login_required')
      return {
        kind: 'info',
        text: t('Sign in to your AI account before checking stalled tasks.'),
      }
    if (error.code === 'berga_runtime_unsupported')
      return {
        kind: 'info',
        text: t('Update your computer or turn on IA do Mexerica to check stalled tasks.'),
      }

    return {
      kind: 'info',
      text: t('Connect a computer with an AI account to check stalled tasks.'),
    }
  }

  return { kind: 'error', text: t('Could not check stalled tasks.') }
}

const SEND_CONFLICT_MESSAGES: Partial<Record<string, () => string>> = {
  berga_autopilot_busy: () => t('This task is busy or has queued messages. Open it instead.'),
  berga_autopilot_stale: () => t('This task changed since the check. Refresh stalled tasks.'),
  berga_autopilot_privacy_changed: () =>
    t('This task is no longer private or uses Full Access, so nothing was sent.'),
  berga_autopilot_already_sent: () => t('A reply was already sent for this proposal.'),
  berga_autopilot_sending: () => t('A reply is already being sent for this proposal.'),
  berga_autopilot_closed: () => t('This proposal is already closed.'),
}

export function sendErrorNotice(error: unknown): AutopilotNotice {
  if (error instanceof BergaError) {
    // The backend maps gateway timeouts to 503 at the HTTP boundary.
    if (
      (error.status === 503 || error.status === 504) &&
      error.code === 'berga_autopilot_timeout'
    ) {
      return {
        kind: 'info',
        text: t(
          'Sending is taking longer than expected. Open the task to check before trying again.',
        ),
      }
    }
    if (error.status === 503 && error.code === 'berga_autopilot_unavailable') {
      return {
        kind: 'info',
        text: t('Could not confirm the task is idle right now. Try again in a moment.'),
      }
    }
    if (error.status === 409 && error.code) {
      const conflict = SEND_CONFLICT_MESSAGES[error.code]

      if (conflict) return { kind: 'info', text: conflict() }
      if (error.code.startsWith('berga_runtime_')) return diagnoseErrorNotice(error)
    }
  }

  return { kind: 'error', text: t('Could not send this reply.') }
}

export function scheduleStatusText(settings: AutopilotSettings): string | null {
  if (!settings.scheduleEnabled) return null
  if (settings.paused) return pausedText(settings)
  if (settings.focusNow) return t('Waiting for Focus mode to end.')
  if (settings.quietNow) return t('Waiting for quiet hours to end.')
  if (settings.scansRemainingToday === 0) {
    return t('Daily check limit reached ({used}/{limit}).', {
      used: settings.scansToday,
      limit: settings.dailyScanLimit,
    })
  }
  const nextTime = settings.nextScanAt ? shortTime(settings.nextScanAt) : ''

  if (nextTime) {
    return t('{used} of {limit} checks today · Next check {time}', {
      used: settings.scansToday,
      limit: settings.dailyScanLimit,
      time: nextTime,
    })
  }

  return t('{used} of {limit} checks today', {
    used: settings.scansToday,
    limit: settings.dailyScanLimit,
  })
}

export function scheduleSummaryLine(
  settings: AutopilotSettings | undefined,
  visible: boolean,
): string | null {
  if (!visible || !settings?.scheduleEnabled) return null
  if (
    settings.paused ||
    settings.focusNow ||
    settings.quietNow ||
    settings.scansRemainingToday === 0
  )
    return scheduleStatusText(settings)
  if (settings.autonomousEnabled) {
    return t('Bounded automatic replies on · {used} of {limit} replies today', {
      used: settings.autoSendsToday,
      limit: settings.dailyAutoSendLimit,
    })
  }

  return t('Automatic checks on · {used} of {limit} today', {
    used: settings.scansToday,
    limit: settings.dailyScanLimit,
  })
}

export function autoSendStatusText(settings: AutopilotSettings): string | null {
  if (!settings.scheduleEnabled || !settings.autonomousEnabled) return null
  if (settings.autoSendsRemainingToday === 0) {
    return t('Daily automatic reply limit reached ({used}/{limit}).', {
      used: settings.autoSendsToday,
      limit: settings.dailyAutoSendLimit,
    })
  }

  return t('{used} of {limit} automatic replies today', {
    used: settings.autoSendsToday,
    limit: settings.dailyAutoSendLimit,
  })
}

const AUDIT_OUTCOME_LABELS: Record<AutopilotAuditOutcome, () => string> = {
  sent_assisted: () => t('Sent after review'),
  sent_auto: () => t('Sent automatically'),
  timed_out: () => t('Delivery timed out'),
  refused_busy: () => t('Skipped: task busy'),
  refused_stale: () => t('Skipped: task changed'),
  refused_privacy: () => t('Skipped: privacy or Full Access'),
  refused_unavailable: () => t('Skipped: task state unavailable'),
  refused_duplicate: () => t('Skipped: already sent'),
  refused_policy: () => t('Held for review'),
  refused_cooldown: () => t('Skipped: cooldown active'),
  refused_budget: () => t('Skipped: daily reply limit reached'),
  failed_delivery: () => t('Delivery failed'),
}

export function auditOutcomeLabel(outcome: AutopilotAuditOutcome): string {
  return AUDIT_OUTCOME_LABELS[outcome]()
}

export function ruleKindLabel(kind: AutopilotRule['kind']): string {
  if (kind === 'skip_pattern') return t('Skip pattern')
  if (kind === 'nudge_preference') return t('Reply style')

  return t('Boundary')
}

export function ruleErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof BergaError) {
    if (error.code === 'conflict') return t('This rule changed elsewhere')
    if (error.code === 'berga_autopilot_rules_limit') {
      return t('You have reached the maximum number of active operational rules.')
    }
    if (error.code === 'berga_autopilot_memory_paused') {
      return t('Memory learning is paused. Resume it before suggesting or enabling rules.')
    }
    if (error.code === 'berga_autopilot_rule_evidence_stale') {
      return t(
        'The evidence for this rule is no longer eligible. Refresh suggestions and try again.',
      )
    }
    if (error.code === 'berga_autopilot_rules_cooldown') {
      return t('Wait a moment before learning new operational rules again.')
    }
  }

  return fallback
}

export function ruleSuggestMessage(suggested: number): string {
  if (suggested <= 0) return t('No new operational rules found in recent private tasks.')
  if (suggested === 1) return t('1 new operational rule ready for review.')

  return t('{count} new operational rules ready for review.', { count: String(suggested) })
}

export function ruleDecisionMessage(decision: AutopilotRuleDecision): string {
  if (decision === 'enable') return t('Operational rule enabled.')
  if (decision === 'dismiss') return t('Operational rule dismissed.')

  return t('Operational rule revoked.')
}
