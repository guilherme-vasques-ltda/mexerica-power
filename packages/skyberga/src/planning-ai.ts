// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export type PlanningPreference = 'fast' | 'agent'

export const isPlanningPreference = (value: unknown): value is PlanningPreference =>
  value === 'fast' || value === 'agent'

export type PlanningFallback = 'no_approved' | 'consent' | 'offline'

export type PlanningAi =
  | { source: 'agent'; label?: string; fallback?: PlanningFallback }
  | { source: 'fast'; label: string }

export type PlanningAiView = { preference: PlanningPreference; effective: PlanningAi }

export function readPlanningAi(value: unknown): PlanningAi | undefined {
  if (typeof value !== 'object' || value === null) return
  const { source, label, fallback } = value as {
    source?: unknown
    label?: unknown
    fallback?: unknown
  }
  const named = typeof label === 'string' && label.trim().length > 0 && label.length <= 200

  if (source === 'fast' && named && fallback === undefined) return { source, label }
  if (source !== 'agent' || (label !== undefined && !named)) return
  if (
    fallback !== undefined &&
    fallback !== 'no_approved' &&
    fallback !== 'consent' &&
    fallback !== 'offline'
  )
    return

  return { source, ...(named && { label }), ...(fallback && { fallback }) }
}
