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

export type BergaReviewer = { requestedModel: string; confirmedModel: string | null }

/** An AI by its parts; `account` is the name the person gave to an added one. */
export type BergaAi = { agent: string; account?: string; computer?: string }

/** Why a step runs on the AI it runs on, as an updated server sends it. */
export type BergaChoice = {
  ai: BergaAi
  model?: string
  why: 'step' | 'rule' | 'own' | 'fallback'
  insteadOf?: BergaAi
  /** The AIs passed over because they spend one plan and it ran out. */
  spentTogether: BergaAi[]
  /** Absent when there was no valid reading. */
  usedPercent?: number
  sharedWith: BergaAi[]
}

/** A monthly ceiling keeps the step from running; the receipt lets the person start it anyway. */
export type BergaCeiling = {
  kind: 'unmeasured' | 'unread' | 'spent' | 'runs'
  receipt: string
  /** It had already run, and what waits is its automatic retry. */
  started?: true
}

export type BergaStep = {
  index?: number
  /** It can be stopped by itself now; an older server never says so. */
  canStop?: true
  blockedBy?: number[]
  /** Recovery was claimed; a task restart is not confirmed. */
  recoveryAttempted?: true
  recoveryResponded?: true
  sessionId?: string
  botId: string
  title: string
  status: string
  reason?: string
  /** A reason the app says in the person's language; `reason` is the server's text for any other. */
  reasonCode?: 'stalled_after_retry' | 'missing_outcome'
  /** The server's own text, for a server that sends no `choice`. */
  routingReason?: string
  choice?: BergaChoice
  ceiling?: BergaCeiling
  reviewer?: BergaReviewer
  summary?: string
  /** The structured outcome when the helper closed the step with one; an older server sends none. */
  outcome?: BergaStepOutcome
  /** Only on a step that repeats; an older server sends none. */
  until?: BergaUntil
  /** A different report arrived after the outcome and was held for the owner to review. */
  held?: boolean
  usageHeld?: true
  /** The project the step works in; an older server sends none. */
  project?: { id: string; name: string }
}
