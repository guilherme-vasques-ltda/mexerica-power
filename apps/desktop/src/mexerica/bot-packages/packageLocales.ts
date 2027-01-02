import type { BotPackageCard } from './contract.ts'

export type CatalogMessages = Record<string, string>

export function localizePackageCard(
  card: BotPackageCard,
  messages: CatalogMessages = {},
  ui: (text: string) => string,
): BotPackageCard {
  const tr = (value: string) => messages[value] ?? value
  const lines = (values: string[]) => values.map(tr)
  const localized: BotPackageCard = {
    ...card,
    name: tr(card.name),
    category: tr(card.category),
    summary: tr(card.summary),
    highlights: lines(card.highlights),
    examples: lines(card.examples),
    memories: lines(card.memories),
    skills: card.skills.map((item) => ({ ...item, description: tr(item.description) })),
    commands: card.commands.map((item) => ({ ...item, description: tr(item.description) })),
    routines: card.routines.map((item) => ({ ...item, name: tr(item.name) })),
    requirements: card.requirements.map((item) => ({ ...item, reason: tr(item.reason) })),
  }

  if (card.id !== 'gestao-tributaria-br') return localized

  return {
    ...localized,
    summary: ui(
      'Get help with business accounting in Brazil, from Simples Nacional to importing goods from China for resale.',
    ),
    highlights: [
      ui(
        'Check debts with Receita Federal and PGFN and track separate deadlines for appeals and settling debts.',
      ),
      ui('Compare tax regimes, payment plans and costs using each company’s data.'),
      ui('Find each state’s tax portals and learn which documents to keep.'),
    ],
  }
}
