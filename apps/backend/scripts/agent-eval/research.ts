import { COMPARISON_DOC, COMPARISON_SECTION } from '@/mexerica/research/comparison'
import { comparisonScenarios } from '@/mexerica/research/comparison-scenarios'

import type { Variant } from './results'

export async function withComparisonGuide(prompt: string, variant: Variant, scenarioId: string) {
  if (!comparisonScenarios.some(({ id }) => id === scenarioId)) return prompt

  // Both variants have the same product prompt. Only the updated variant has read the guide.
  if (variant === 'antes') return prompt
  const { MEXERICA_DOCS_TOOL } = await import('@/mexerica/berga/docs-tool')
  const { content } = await MEXERICA_DOCS_TOOL.read(
    { actor: { locale: 'pt-BR' } },
    { doc: COMPARISON_DOC, section: COMPARISON_SECTION },
  )

  if (!content?.startsWith(`### ${COMPARISON_SECTION}\n`))
    throw new Error('Bundled comparison section is unavailable')

  return `${prompt}\n\n${content}`
}
