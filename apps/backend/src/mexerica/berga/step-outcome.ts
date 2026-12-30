// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { clip, LIMITS } from './dispatch-store'

import type { BergaStepStatus } from './dispatch-store'

export const OUTCOME_KINDS = ['done', 'blocked', 'incomplete', 'handoff_needed'] as const
export type BergaOutcomeKind = (typeof OUTCOME_KINDS)[number]

export type StepOutcomeInput = {
  kind: BergaOutcomeKind
  summary: string
  evidence: string
  remaining: string
}

export type StoredOutcome = StepOutcomeInput & { reportId: string; at: Date }

const isControl = (char: string) => {
  const code = char.charCodeAt(0)

  return (code < 32 && code !== 9 && code !== 10 && code !== 13) || code === 127
}

const plainText = (value: unknown): string | undefined =>
  typeof value === 'string'
    ? Array.from(value, (char) => (isControl(char) ? '' : char))
        .join('')
        .trim()
    : undefined

export function readStepOutcome(data: unknown, summary: unknown): StepOutcomeInput | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null
  const raw = data as Record<string, unknown>
  const kind = OUTCOME_KINDS.find((candidate) => candidate === raw.outcome)

  if (!kind) return null
  const cleanSummary = plainText(summary)
  const evidence = plainText(raw.evidence)
  const rawRemaining = raw.remaining === undefined ? '' : plainText(raw.remaining)

  if (!cleanSummary || !evidence || rawRemaining === undefined) return null
  if (kind !== 'done' && !rawRemaining) return null

  return {
    kind,
    summary: clip(cleanSummary, LIMITS.summary),
    evidence: clip(evidence, LIMITS.evidence),
    remaining: clip(rawRemaining, LIMITS.remaining),
  }
}

export const outcomeStatus = (kind: BergaOutcomeKind): BergaStepStatus =>
  kind === 'done' ? 'done' : 'blocked'
