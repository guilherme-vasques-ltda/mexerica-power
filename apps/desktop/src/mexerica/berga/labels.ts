import { t } from '../../i18n/index.ts'
import { clockLabel } from '../clock-format/preference.ts'

import { hasUsageHold, pausedStepCount, requestNeedsYou } from './request-status.ts'
import { stepProgress } from './tower-model.ts'
import { untilEndLabel } from './until-labels.ts'

import type { TowerTab } from './tower-model.ts'
import type {
  AutonomyDecision,
  AutonomyLearning,
  AutonomyRule,
  AutopilotReasonCode,
  AutopilotVerdict,
  BergaOutcomeKind,
  BergaRequest,
  BergaStep,
  ReportDelivery,
  TowerStatus,
} from './types.ts'

export function pauseLabel(request: BergaRequest) {
  if (request.pause?.state === 'pausing') return t('Pausing')
  if (request.pause?.state === 'paused') return t('Paused')

  return null
}

/** A request's state on its own: a failed request paused by outcomes needs the person. */
export function requestStatusLabel(request: BergaRequest): string {
  if (requestNeedsYou(request)) return t('Needs you')
  if (hasUsageHold(request)) return t('Usage limit reached')

  return request.status === 'attention'
    ? anyStatusLabel(request.status)
    : (pauseLabel(request) ?? anyStatusLabel(request.status))
}

/** The short state label shared by the list rows and the detail header badge. */
export function requestRowLabel(request: BergaRequest): string {
  return requestStatusLabel(request)
}

/** The detail header's meta line: progress, what waits on the person and when it started. */
export function requestMeta(request: BergaRequest, now = new Date()): string {
  const { done, total } = stepProgress(request)
  const waiting = pausedStepCount(request)

  return [
    total > 0 &&
      (done === 1
        ? t('1 of {total} completed', { total })
        : t('{done} of {total} completed', { done, total })),
    waiting > 0 &&
      (waiting === 1
        ? t('{count} waits for you', { count: waiting })
        : t('{count} wait for you', { count: waiting })),
    request.createdAt && t('Created at {time}', { time: shortTime(request.createdAt, now) }),
  ]
    .filter(Boolean)
    .join(' · ')
}

export function statusLabel(status: TowerStatus): string {
  switch (status) {
    case 'attention':
      return t('Needs you')
    case 'working':
      return t('In progress')
    case 'waiting':
      return t('Waiting')
    case 'blocked':
      return t('Blocked')
    case 'failed':
      return t('Failed')
    case 'ready':
      return t('Ready for review|berga')
    case 'done':
      return t('Delivered')
    case 'unknown':
      return t('Status to confirm')
  }
}

export const KNOWN_STATUSES = new Set<string>([
  'attention',
  'working',
  'waiting',
  'blocked',
  'failed',
  'ready',
  'done',
  'unknown',
])

/** A request's or step's state: named when the tower knows it, else as the server wrote it. */
export function anyStatusLabel(status: string): string {
  if (KNOWN_STATUSES.has(status)) return statusLabel(status as TowerStatus)
  switch (status) {
    case 'queued':
    case 'pending':
      return t('Queued')
    case 'running':
      return t('In progress')
    case 'delivered':
    case 'completed':
      return t('Delivered')
    case 'stopped':
    case 'cancelled':
    case 'canceled':
      return t('Stopped')
    case 'skipped':
      return t('Skipped')
    default:
      return status || t('Status to confirm')
  }
}

export function tabLabel(tab: TowerTab): string {
  switch (tab) {
    case 'needs':
      return t('Needs you')
    case 'active':
      return t('In progress')
    case 'blocked':
      return t('Blocked')
    case 'done':
      return t('Delivered')
    case 'all':
      return t('All')
  }
}

export function deliveryLabel(delivery: ReportDelivery): string {
  switch (delivery) {
    case 'queued':
      return t('Report queued')
    case 'delivered':
      return t('Report delivered')
    case 'failed':
      return t('Report not delivered')
    case 'dropped':
      return t('Report dropped')
  }
}

/** A short local time: today as a time, otherwise day and time. */
export function shortTime(iso: string | undefined, now = new Date()): string {
  if (!iso) return ''
  const date = new Date(iso)

  if (Number.isNaN(date.getTime())) return ''

  return clockLabel(
    date,
    date.toDateString() === now.toDateString()
      ? {}
      : {
          day: 'numeric',
          month: 'short',
        },
  )
}

export function readLabel(rule: Extract<AutonomyLearning, { kind: 'read' }>) {
  switch (rule.tool) {
    case 'berga_overview':
      return t('View work and specialists in the Control tower')
    case 'berga_directory':
      return t('List Bots available for handoffs')
    case 'list_agent_runtimes':
      return t('View available computers, models and quotas')
  }
}

export function ruleStatus(status: AutonomyRule['status']) {
  switch (status) {
    case 'active':
      return t('Active|approval')
    case 'expired':
      return t('Expired|approval')
    case 'exhausted':
      return t('Use limit reached')
    case 'revoked':
      return t('Revoked|approval')
    case 'paused':
      return t('Paused|approval')
    case 'suggested':
      return t('Suggested|approval')
  }
}

export function suggestion(rule: AutonomyRule) {
  if (rule.approvedAt.length !== 5) return t('Allow automatic approval?')

  return rule.kind === 'handoff'
    ? t(
        'You approved 5 out of 5 identical handoffs. May I approve the next ones using the same criteria?',
      )
    : t('You approved the same lookup 5 times in a row. May I approve future identical lookups?')
}

export function decisionTitle(decision: AutonomyDecision) {
  switch (decision) {
    case 'enable':
      return t('Allow automatic approval?')
    case 'dismiss':
      return t('Dismiss suggestion?')
    case 'revoke':
      return t('Turn off automatic approval?')
  }
}

export function outcomeKindLabel(kind: BergaOutcomeKind): string {
  switch (kind) {
    case 'done':
      return t('Completed|outcome')
    case 'blocked':
      return t('Blocked|outcome')
    case 'incomplete':
      return t('Incomplete|outcome')
    case 'handoff_needed':
      return t('Needs handoff|outcome')
  }
}

/** A step's state in words: its outcome when it closed with one, else the server status as before. */
export function stepLabel(step: Pick<BergaStep, 'status' | 'outcome' | 'usageHeld'>): string {
  if (step.usageHeld && !step.outcome) return t('Usage limit reached')

  return step.outcome ? outcomeKindLabel(step.outcome.kind) : anyStatusLabel(step.status)
}

const STATUS_TONE: Record<TowerStatus, string> = {
  attention: 'text-status-attention',
  working: 'text-status-success',
  waiting: 'text-secondary',
  blocked: 'text-status-danger',
  failed: 'text-status-danger',
  ready: 'text-status-warning',
  done: 'text-status-success',
  unknown: 'text-status-warning',
}

export function statusTone(status: TowerStatus): string {
  return STATUS_TONE[status]
}

export function outcomeTone(kind: BergaOutcomeKind): string {
  switch (kind) {
    case 'done':
      return 'text-status-success'
    case 'blocked':
      return 'text-status-danger'
    case 'incomplete':
      return 'text-status-warning'
    case 'handoff_needed':
      return 'text-status-attention'
  }
}

/** The color token that matches the step's icon, used on its state word. */
export function stepTone(step: Pick<BergaStep, 'status' | 'outcome'>): string {
  if (step.outcome) return outcomeTone(step.outcome.kind)

  return KNOWN_STATUSES.has(step.status) ? statusTone(step.status as TowerStatus) : 'text-primary'
}

/** Why a step failed: said in the person's language when the server named the reason, else as it wrote it. */
export function stepReason(
  step: Pick<BergaStep, 'reason' | 'reasonCode' | 'until'>,
): string | undefined {
  if (step.until?.end) return untilEndLabel(step.until.end)
  if (step.reasonCode === 'stalled_after_retry')
    return t('The step stopped twice without a result, even after one automatic retry.')
  if (step.reasonCode === 'missing_outcome') return t('It finished without evidence.')

  return step.reason
}

export function autopilotVerdictLabel(verdict: AutopilotVerdict): string {
  return verdict === 'nudge' ? t('Suggested reply') : t('Needs your decision')
}

export function autopilotReasonLabel(code: AutopilotReasonCode): string {
  switch (code) {
    case 'awaiting_confirmation':
      return t('Waiting for confirmation')
    case 'transient_failure':
      return t('Temporary failure')
    case 'needs_decision':
      return t('Needs a decision')
    case 'completed':
      return t('Already finished')
    case 'unclear':
      return t('Unclear state')
  }
}
