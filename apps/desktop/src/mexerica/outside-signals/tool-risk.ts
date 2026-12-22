const REASONS = ['hidden_instruction', 'asks_for_secret', 'hidden_text', 'confusing_name'] as const

export type ToolRiskReason = (typeof REASONS)[number]

/** Why an external tool deserves attention, as the server read its whole declaration. */
export type ToolRisk = { reasons: ToolRiskReason[]; description?: string }

/** The optional field as the screens carry it. */
export function toolRiskField(value: unknown): { risk?: ToolRisk } {
  const risk = toolRiskOf(value)

  return risk ? { risk } : {}
}

/** The reasons this app knows; nothing when the field is absent, malformed or all unknown. */
export function toolRiskOf(value: unknown): ToolRisk | undefined {
  if (!value || typeof value !== 'object') return
  const { reasons: said, description } = value as { reasons?: unknown; description?: unknown }

  if (!Array.isArray(said)) return
  const reasons = REASONS.filter((reason) => said.includes(reason))

  if (reasons.length === 0) return

  return {
    reasons,
    ...(typeof description === 'string' && description ? { description } : {}),
  }
}
