// Mexerica (MEP-1207): the skip a gate answers when it could not check (fail-closed).
import type { GateEvaluationResult } from './types'

export const errorSkip = (
  kind: GateEvaluationResult['kind'],
  reason: string,
  startedAt: number,
): GateEvaluationResult => ({
  decision: 'skip',
  kind,
  reason,
  errored: true,
  durationMs: Date.now() - startedAt,
})
