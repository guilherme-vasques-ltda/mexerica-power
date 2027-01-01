// Where option details fit: one choice among written options, on a card the owner decides from.
import type { AskedOptionDetail } from './types'

const CATEGORIES = new Set(['preference', 'approval', 'risk_tradeoff'])

type Choice = {
  options?: readonly string[]
  multiSelect?: boolean
  optionDetails?: readonly Pick<AskedOptionDetail, 'option'>[]
}

export type Card = Choice & { category?: unknown; questions?: readonly Choice[] }

function choiceProblem({ options, multiSelect, optionDetails }: Choice): string | null {
  if (!optionDetails) return null
  if (multiSelect) return '`optionDetails` is for a single choice: leave `multiSelect` off.'
  if (!options?.length) return '`optionDetails` needs `options`.'
  const seen = new Set<string>()

  for (const { option } of optionDetails) {
    if (!options.includes(option))
      return `\`optionDetails\` names ${JSON.stringify(option)}, which is not one of \`options\`.`
    if (seen.has(option)) return `\`optionDetails\` names ${JSON.stringify(option)} twice.`
    seen.add(option)
  }

  return null
}

export function optionDetailsProblem(card: Card): string | null {
  const choices = [card, ...(card.questions ?? [])]

  if (!choices.some((choice) => choice.optionDetails)) return null
  if (typeof card.category !== 'string' || !CATEGORIES.has(card.category))
    return '`optionDetails` is only for `preference`, `approval` and `risk_tradeoff` questions.'

  return choices.map(choiceProblem).find(Boolean) ?? null
}
