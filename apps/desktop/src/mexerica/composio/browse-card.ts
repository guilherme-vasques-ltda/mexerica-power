import type { ReactNode } from 'react'

/** One card of the Connectors grid, whatever it comes from, with what the tabs and sort read. */
export type BrowseCard = {
  key: string
  name: string
  connected: boolean
  shared: boolean
  node: ReactNode
}

export type CardSort = 'default' | 'name' | 'connected'

/** The tabs over the grid: every card, the connected ones, or the ones shared with the team. */
export type CardView = 'all' | 'connected' | 'shared'

export const CARD_VIEWS: readonly CardView[] = ['all', 'connected', 'shared']

export const inView = (card: { connected: boolean; shared: boolean }, view: CardView) =>
  view === 'all' || (view === 'connected' ? card.connected : card.shared)

/** The cards in the order picked: as listed, by name, or the connected ones first. */
export function sortCards<C extends { name: string; connected: boolean }>(
  cards: readonly C[],
  sort: CardSort,
): C[] {
  if (sort === 'name') return cards.toSorted((a, b) => a.name.localeCompare(b.name))
  if (sort === 'connected') {
    return cards.toSorted((a, b) => Number(b.connected) - Number(a.connected))
  }

  return [...cards]
}
