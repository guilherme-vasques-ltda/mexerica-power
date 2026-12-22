// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

export const AUTOPILOT_PROPOSAL_ID = /^[a-f0-9]{64}$/iu
export const AUTOPILOT_MAX_REPLY_CHARS = 500
export const AUTOPILOT_VERDICTS = ['nudge', 'needs_user'] as const
export type AutopilotVerdict = (typeof AUTOPILOT_VERDICTS)[number]
export const AUTOPILOT_REASON_CODES = [
  'awaiting_confirmation',
  'transient_failure',
  'needs_decision',
  'completed',
  'unclear',
] as const
export type AutopilotReasonCode = (typeof AUTOPILOT_REASON_CODES)[number]
export const AUTOPILOT_CONFIDENCES = ['high', 'medium', 'low'] as const
export type AutopilotConfidence = (typeof AUTOPILOT_CONFIDENCES)[number]
export const AUTOPILOT_DELIVERY_MODES = ['assisted', 'auto'] as const
export type AutopilotDeliveryMode = (typeof AUTOPILOT_DELIVERY_MODES)[number]
export const AUTOPILOT_AUDIT_OUTCOMES = [
  'sent_assisted',
  'sent_auto',
  'timed_out',
  'refused_busy',
  'refused_stale',
  'refused_privacy',
  'refused_unavailable',
  'refused_duplicate',
  'refused_policy',
  'refused_cooldown',
  'refused_budget',
  'failed_delivery',
] as const
export type AutopilotAuditOutcome = (typeof AUTOPILOT_AUDIT_OUTCOMES)[number]

export type AutopilotProposal = {
  id: string
  sessionId: string
  taskTitle: string
  verdict: AutopilotVerdict
  reasonCode: AutopilotReasonCode
  summary: string
  suggestedReply?: string
  confidence: AutopilotConfidence
  analyzedAt: string
}

export type AutopilotDiagnoseResult = {
  checked: number
  created: number
  failed: number
  proposals: AutopilotProposal[]
}

export type AutopilotSendResult = {
  ok: true
  id: string
  sessionId: string
  messageId: string
  sentAt: string
  mode: AutopilotDeliveryMode
}

export type AutopilotAuditEntry = {
  id: string
  proposalId: string
  sessionId: string
  taskTitle: string
  mode: AutopilotDeliveryMode
  outcome: AutopilotAuditOutcome
  reasonCode: AutopilotReasonCode
  detailCode?: string
  messageId?: string
  createdAt: string
}

export const AUTOPILOT_INTERVAL_OPTIONS = [15, 30, 60, 120] as const
export type AutopilotIntervalMinutes = (typeof AUTOPILOT_INTERVAL_OPTIONS)[number]
export const AUTOPILOT_DAILY_SCAN_OPTIONS = [4, 8, 12, 24] as const
export const AUTOPILOT_MIN_DAILY_SCAN_LIMIT = 1
export const AUTOPILOT_MAX_DAILY_SCAN_LIMIT = 24
export const AUTOPILOT_COOLDOWN_OPTIONS = [15, 30, 60, 120, 360] as const
export type AutopilotCooldownMinutes = (typeof AUTOPILOT_COOLDOWN_OPTIONS)[number]
export const AUTOPILOT_DEFAULT_COOLDOWN_MINUTES: AutopilotCooldownMinutes = 60
export const AUTOPILOT_DAILY_AUTO_OPTIONS = [1, 3, 5, 10] as const
export const AUTOPILOT_MIN_DAILY_AUTO_SEND_LIMIT = 1
export const AUTOPILOT_MAX_DAILY_AUTO_SEND_LIMIT = 10
export const AUTOPILOT_DEFAULT_DAILY_AUTO_SEND_LIMIT = 3
export const AUTOPILOT_SKIP_REASONS = [
  'quiet_hours',
  'focus',
  'daily_limit',
  'runtime_unavailable',
  'scan_error',
] as const
export type AutopilotSkipReason = (typeof AUTOPILOT_SKIP_REASONS)[number]

/** Unread notices that pause the checks; 0 never pauses. */
export const AUTOPILOT_UNREAD_LIMITS = [0, 3, 5, 10, 20] as const
export type AutopilotUnreadLimit = (typeof AUTOPILOT_UNREAD_LIMITS)[number]
export const AUTOPILOT_UNREAD_DAYS = [1, 3, 7] as const
export type AutopilotUnreadDays = (typeof AUTOPILOT_UNREAD_DAYS)[number]
export const AUTOPILOT_SCHEDULE_EVENTS = [
  'late_round',
  'paused_unread',
  'resumed',
  'review_kept',
  'review_paused',
] as const
/** The answers to the monthly question about the automatic checks. */
export const AUTOPILOT_REVIEW_DECISIONS = ['keep', 'pause'] as const
export type AutopilotReviewDecision = (typeof AUTOPILOT_REVIEW_DECISIONS)[number]

/** What happened to the schedule itself, beside the replies in the activity. */
export type AutopilotScheduleEvent = {
  id: string
  event: (typeof AUTOPILOT_SCHEDULE_EVENTS)[number]
  /** When the late round was due. */
  dueAt?: string
  unread?: number
  createdAt: string
}

export type AutopilotActivity = {
  entries: AutopilotAuditEntry[]
  events: AutopilotScheduleEvent[]
}

export type AutopilotSettings = {
  scheduleEnabled: boolean
  paused: boolean
  intervalMinutes: AutopilotIntervalMinutes
  dailyScanLimit: number
  scansToday: number
  scansRemainingToday: number
  autonomousEnabled: boolean
  dailyAutoSendLimit: number
  cooldownMinutes: AutopilotCooldownMinutes
  autoSendsToday: number
  autoSendsRemainingToday: number
  revision: number
  quietNow: boolean
  focusNow: boolean
  nextScanAt?: string
  lastScanAt?: string
  lastAutoSendAt?: string
  lastSkipReason?: AutopilotSkipReason
  lastSkipAt?: string
  /** The unread limits; a server that cannot pause on unread notices sends none. */
  unreadPauseLimit?: AutopilotUnreadLimit
  unreadPauseDays?: AutopilotUnreadDays
  /** Only when the server paused the checks, never for the person's own pause. */
  pausedReason?: 'unread_notices'
  pausedAt?: string
  pausedUnread?: number
  /** When the last check was due; only if it ran late. */
  lastScanDueAt?: string
}

export type AutopilotSettingsPatch = {
  revision: number
  scheduleEnabled?: boolean
  paused?: boolean
  intervalMinutes?: AutopilotIntervalMinutes
  dailyScanLimit?: number
  autonomousEnabled?: boolean
  dailyAutoSendLimit?: number
  cooldownMinutes?: AutopilotCooldownMinutes
  unreadPauseLimit?: AutopilotUnreadLimit
  unreadPauseDays?: AutopilotUnreadDays
  locale?: string
}

export const AUTOPILOT_RULE_KINDS = ['skip_pattern', 'nudge_preference', 'boundary'] as const
export type AutopilotRuleKind = (typeof AUTOPILOT_RULE_KINDS)[number]
export const AUTOPILOT_RULE_STATUSES = ['suggested', 'enabled', 'dismissed', 'revoked'] as const
export type AutopilotRuleStatus = (typeof AUTOPILOT_RULE_STATUSES)[number]
export const AUTOPILOT_RULE_DECISIONS = ['enable', 'dismiss', 'revoke'] as const
export type AutopilotRuleDecision = (typeof AUTOPILOT_RULE_DECISIONS)[number]

export type AutopilotRuleEvidence = {
  sessionId: string
  at: string
  text: string
}

export type AutopilotRule = {
  id: string
  kind: AutopilotRuleKind
  status: AutopilotRuleStatus
  title: string
  instruction: string
  evidence: AutopilotRuleEvidence[]
  revision: number
  createdAt: string
  updatedAt: string
  enabledAt?: string
  revokedAt?: string
}

export type AutopilotRulesList = {
  rules: AutopilotRule[]
  maxEnabled: number
  memoryPaused: boolean
}

export type AutopilotRulesSuggestResult = AutopilotRulesList & {
  suggested: number
}

export type AutopilotRuleAnswerResult = {
  ok: true
  rule: AutopilotRule
}
