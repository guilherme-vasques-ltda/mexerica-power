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
