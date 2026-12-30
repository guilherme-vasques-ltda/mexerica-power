export const OUTCOME_KINDS = ['done', 'blocked', 'incomplete', 'handoff_needed'] as const
export type BergaOutcomeKind = (typeof OUTCOME_KINDS)[number]

export type BergaStepOutcome = {
  kind: BergaOutcomeKind
  summary: string
  evidence: string
  remaining: string
  at: string
}

export const UNTIL_ENDS = [
  'met',
  'attempts',
  'time',
  'cost',
  'cost_unknown',
  'unreadable',
  'cancelled',
  'gave_up',
] as const
export type BergaUntilEnd = (typeof UNTIL_ENDS)[number]
export const CHECK_STATES = ['passed', 'failed', 'pending'] as const

export type BergaAttempt = {
  startedAt: string
  summary?: string
  costUsd?: number
  check?: { state: (typeof CHECK_STATES)[number]; failed: string[] }
}

/** A step that repeats until a pull request's checks pass, its limits and what each attempt gave. */
export type BergaUntil = {
  pullRequest: string
  attempt: number
  maxAttempts: number
  maxCostUsd: number
  costUsd?: number
  deadlineAt?: string
  verifying?: boolean
  end?: BergaUntilEnd
  /** The Task was asked to stop at the end and did not confirm it. */
  stopUnconfirmed?: boolean
  attempts: BergaAttempt[]
}

export type BergaDeliveryLink = { id: string; name?: string; part?: string }
export type BergaReviewer = { requestedModel: string; confirmedModel: string | null }

export type BergaStep = {
  delivery?: BergaDeliveryLink
  index?: number
  blockedBy?: number[]
  sessionId?: string
  botId: string
  title: string
  status: string
  reason?: string
  /** A reason the app says in the person's language; `reason` is the server's text for any other. */
  reasonCode?: 'stalled_after_retry' | 'missing_outcome'
  routingReason?: string
  reviewer?: BergaReviewer
  summary?: string
  /** The structured outcome when the helper closed the step with one; an older server sends none. */
  outcome?: BergaStepOutcome
  /** Only on a step that repeats; an older server sends none. */
  until?: BergaUntil
  /** A different report arrived after the outcome and was held for the owner to review. */
  held?: boolean
  usageHeld?: true
}
