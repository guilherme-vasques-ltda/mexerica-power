// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export type PlanningPreference = 'fast' | 'agent'

export const isPlanningPreference = (value: unknown): value is PlanningPreference =>
  value === 'fast' || value === 'agent'

export type PlanningAi = { source: 'agent'; label?: string } | { source: 'fast'; label: string }

export type PlanningAiView = { preference: PlanningPreference; effective: PlanningAi }

export function readPlanningAi(value: unknown): PlanningAi | undefined {
  if (typeof value !== 'object' || value === null) return
  const { source, label } = value as Partial<PlanningAi>
  const named = typeof label === 'string' && label.trim().length > 0 && label.length <= 200

  if (source === 'agent' && label === undefined) return { source }
  if (named && (source === 'agent' || source === 'fast')) return { source, label }
}
