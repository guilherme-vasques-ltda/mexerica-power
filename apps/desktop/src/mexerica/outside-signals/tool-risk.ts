import { t } from '../../i18n/index.ts'

const REASONS = {
  hidden_instruction: () => t('The description of this tool tries to give the Bot an order.'),
  asks_for_secret: () =>
    t('The description of this tool asks for passwords, private files or your conversations.'),
  hidden_text: () => t('The description of this tool has text that people cannot see.'),
  confusing_name: () => t('The name of this tool can be mistaken for another one.'),
}

type ToolRiskReason = keyof typeof REASONS

/** Why an external tool deserves attention, as the server read its whole declaration. */
export type ToolRisk = { reasons: ToolRiskReason[]; description?: string }

const ORDER = Object.keys(REASONS) as ToolRiskReason[]

export const toolRiskReason = (reason: ToolRiskReason): string => REASONS[reason]()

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
  const reasons = ORDER.filter((reason) => said.includes(reason))

  if (reasons.length === 0) return

  return {
    reasons,
    ...(typeof description === 'string' && description ? { description } : {}),
  }
}
