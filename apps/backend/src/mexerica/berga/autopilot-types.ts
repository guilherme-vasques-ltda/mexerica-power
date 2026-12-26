// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { Scope } from './proposal-store'

export const AUTOPILOT_VERDICTS = ['nudge', 'needs_user', 'finished'] as const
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

export type AutopilotProposalStatus =
  'analyzing' | 'open' | 'sending' | 'sent' | 'dismissed' | 'stale' | 'no_action'

export type AutopilotDeliveryMode = 'assisted' | 'auto'

export type AutopilotProposalDoc = Scope & {
  _id: string
  sessionId: string
  lastHumanMessageId: string
  taskTitle: string
  projectId?: string
  directorWake?: { leaseId: string; revision: number }
  acceptedSuggestion?: boolean
  habitKey?: string
  status: AutopilotProposalStatus
  verdict?: AutopilotVerdict
  reasonCode: AutopilotReasonCode
  summary: string
  suggestedReply?: string
  confidence?: AutopilotConfidence
  /** Created by a scheduled round, so it counts when it stays unread. */
  scheduled?: boolean
  analyzedAt: Date
  updatedAt: Date
  purgeAt: Date
  leaseId?: string
  leaseUntil?: Date
  sendLeaseId?: string
  sendLeaseUntil?: Date
  autoTimedOutAt?: Date
  sentAt?: Date
  sentMessageId?: string
  deliveryMode?: AutopilotDeliveryMode
}

export type AutopilotProposalView = {
  id: string
  sessionId: string
  taskTitle: string
  verdict: Exclude<AutopilotVerdict, 'finished'>
  reasonCode: AutopilotReasonCode
  summary: string
  suggestedReply?: string
  confidence: AutopilotConfidence
  analyzedAt: string
}

export type AutopilotClassification = {
  verdict: AutopilotVerdict
  reasonCode: AutopilotReasonCode
  summary: string
  suggestedReply?: string
  confidence: AutopilotConfidence
}

export type AutopilotClaim =
  { id: string; claimed: true; leaseId: string } | { id: string; claimed: false }

export type AutopilotSendResult = {
  ok: true
  id: string
  sessionId: string
  messageId: string
  sentAt: string
  mode: AutopilotDeliveryMode
}
