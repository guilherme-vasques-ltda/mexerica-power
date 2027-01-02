import { isRaw, text } from './parse-raw.ts'
import { OUTCOME_KINDS } from './step-types.ts'

import type { BergaReviewer, BergaStepOutcome } from './step-types.ts'

export function parseOutcome(value: unknown): BergaStepOutcome | undefined {
  if (!isRaw(value)) return
  const kind = OUTCOME_KINDS.find((entry) => entry === value.kind)
  const summary = text(value.summary)
  const evidence = text(value.evidence)
  const remaining = text(value.remaining)
  const at = text(value.at)

  if (!kind || !summary?.trim() || evidence === undefined || remaining === undefined || !at) return

  return { kind, summary, evidence, remaining, at }
}

export function parseReviewer(value: unknown): BergaReviewer | undefined {
  if (!isRaw(value)) return
  const requestedModel = text(value.requestedModel)

  if (!requestedModel?.trim()) return

  return {
    requestedModel,
    confirmedModel: value.confirmedModel === requestedModel ? requestedModel : null,
  }
}
