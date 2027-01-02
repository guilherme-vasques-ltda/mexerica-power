export type CouncilScope = { teamId: string; userId: string }

export type CouncilInvite = { sessionId: string; questionId: string; revision: number }

export type CouncilDraft = {
  originSessionId: string
  decisionId: string
  question: string
  options: string[]
  facts: string[]
  constraints: string[]
  participantIds?: string[]
  locale?: string
  invite?: CouncilInvite
}

export type CouncilParticipant = { botId: string; name: string; summary: string; model: string }

export type CouncilStatus =
  | 'queued'
  | 'running'
  | 'paused'
  | 'awaiting_evidence'
  | 'completed'
  | 'partial'
  | 'failed'
  | 'stopped'
  | 'expired'

export type CouncilStage = 'opinion_a' | 'opinion_b' | 'critic' | 'reply_a' | 'reply_b' | 'judge'
export type CouncilBudget = { maxCalls: number; durationMs: number; cost: 'unavailable' }
export type CouncilOpinion = {
  proposal: string
  alternative: string
  assumption: string
  test: string
}
export type CouncilCritique = { blindSpot: string; objection: string }
export type CouncilReply = { position: 'kept' | 'changed'; reason: string }
export type CouncilResult = {
  recommendation: string
  decisiveFact: string
  objection: string
  changeCondition: string
}
export type CouncilMarginCriterion = {
  question: string
  source: string
  minimumMarginCents: number
}
export type CouncilThresholdCriterion = {
  kind: 'threshold'
  question: string
  source: string
  metric: string
  unit: string
  operator: 'gte' | 'lte'
  threshold: number
}
export type CouncilCriterion = CouncilMarginCriterion | CouncilThresholdCriterion
export type CouncilMissingEvidence = 'missing' | 'access_denied' | 'stale' | 'interrupted'
export type CouncilObservation =
  | { units: number; unitRevenueCents: number; unitCostCents: number }
  | { value: number }
  | { reason: CouncilMissingEvidence }

export type CouncilEvidence = {
  criterion: CouncilCriterion
  agreedAt: string
  observation?: CouncilObservation
  observedAt?: string
  status: 'pending' | 'calculated' | 'reported' | 'not_verified'
  marginCents?: number
  meetsMinimum?: boolean
}

export type CouncilRequest = {
  reviewDue?: boolean
  id: string
  originSessionId: string
  decisionId: string
  invite?: CouncilInvite
  version: number
  mode: 'standard' | 'review'
  status: CouncilStatus
  question: string
  options: string[]
  facts: string[]
  constraints: string[]
  participants: CouncilParticipant[]
  budget: CouncilBudget
  callsUsed: number
  createdAt: string
  statusSince: string
  deadlineAt: string
  stage?: CouncilStage
  opinions: { a?: CouncilOpinion; b?: CouncilOpinion }
  critique?: CouncilCritique
  replies?: { a?: CouncilReply; b?: CouncilReply }
  result?: CouncilResult
  evidence?: CouncilEvidence
  missing: CouncilStage[]
  interruptionUnconfirmed: boolean
  sharedModel: boolean
  reviewBudget: CouncilBudget
}

export type CouncilPreview = {
  draft: CouncilDraft
  participants: CouncilParticipant[]
  selectedParticipantIds: string[]
  budget: CouncilBudget
  canStart: boolean
  previewToken?: string
  reason?: 'disabled' | 'second_opinion_unavailable' | 'isolation_unavailable'
}

export type CouncilOffer = {
  invite: CouncilInvite
  reason: 'risk_tradeoff'
  requestId?: string
}

export type CouncilControl = 'pause' | 'resume' | 'stop' | 'finish'

export type CouncilRevision = Omit<CouncilDraft, 'originSessionId' | 'decisionId' | 'invite'>

export type CouncilAction =
  | import('./council-decision.ts').JournalAction
  | { action: 'list'; originSessionId?: string }
  | { action: 'get'; id: string }
  | { action: 'settings' }
  | { action: 'setSettings'; enabled: boolean; stopOpen?: boolean }
  | { action: 'preview'; draft: CouncilDraft }
  | { action: 'start'; draft: CouncilDraft; previewToken: string }
  | { action: CouncilControl; id: string; version: number }
  | { action: 'revise'; id: string; version: number; draft: CouncilRevision; previewToken: string }
  | { action: 'review'; id: string; version: number; criterion: CouncilCriterion }
  | { action: 'evidence'; id: string; version: number; observation: CouncilObservation }
  | { action: 'offer'; sessionId: string; questionId: string }
  | { action: 'prepareOffer'; invite: CouncilInvite; locale?: string }
  | { action: 'dismissOffer'; invite: CouncilInvite }

export type CouncilOperation = { kind: 'council'; userId: string; command: CouncilAction }
