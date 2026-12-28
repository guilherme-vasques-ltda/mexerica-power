// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { toolError, toolResult } from '@/lib/mcp/protocol'

export const missingReport = () =>
  toolError(
    'policy_denied: the result is unavailable. The steps may have run. Never restart them or call another tool. ' +
      'Tell the person in their language what is unconfirmed and stop.',
  )

export const reportOf = (value: unknown) =>
  value !== null && typeof value === 'object' && 'status' in value && 'steps' in value
    ? (value as Record<string, unknown>)
    : null

export function stepResult(report: Record<string, unknown>) {
  if (!Array.isArray(report.steps)) return toolResult(report)
  const steps = report.steps.map((step) => {
    if (step?.status !== 'uncertain' || step.reason !== 'cancelled') return step
    const { reason: _interruption, ...result } = step

    return result
  })

  return toolResult({ ...report, steps })
}
