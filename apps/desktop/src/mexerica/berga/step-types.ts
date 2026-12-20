export const OUTCOME_KINDS = ['done', 'blocked', 'incomplete', 'handoff_needed'] as const
export type BergaOutcomeKind = (typeof OUTCOME_KINDS)[number]

export type BergaStepOutcome = {
  kind: BergaOutcomeKind
  summary: string
  evidence: string
  remaining: string
  at: string
}

export type BergaStep = {
  sessionId?: string
  botId: string
  title: string
  status: string
  reason?: string
  /** A reason the app says in the person's language; `reason` is the server's text for any other. */
  reasonCode?: 'stalled_after_retry' | 'missing_outcome'
  routingReason?: string
  summary?: string
  /** The structured outcome when the helper closed the step with one; an older server sends none. */
  outcome?: BergaStepOutcome
  /** A different report arrived after the outcome and was held for the owner to review. */
  held?: boolean
}
