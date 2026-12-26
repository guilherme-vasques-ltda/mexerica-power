import { createContext, createElement } from 'react'

import { PERSONAL_CATEGORY } from '../../views/settings/personalAccounts'
import { t } from '../../i18n'

import { sortCards } from './browse-card'
import { popularCards } from './catalog-popular'

import type { BrowseCard, CardSort } from './browse-card'
import type { CatalogBlock } from './CatalogRows'

/** Pinned services also arrive in ordinary pages. Keep their live card and action only once. */
export function catalogOverview(
  cards: readonly BrowseCard[],
  connected: number,
  showConnected: () => void,
  sort: CardSort,
) {
  const remaining = new Map<string, BrowseCard>()

  for (const card of cards) if (!remaining.has(card.key)) remaining.set(card.key, card)
  const apps = [...remaining.values()].filter((card) => card.connected).slice(0, 6)

  for (const card of apps) remaining.delete(card.key)
  const popular =
    sort === 'default'
      ? popularCards(
          [...remaining.values()].filter((card) => !card.connected && !card.waiting),
        ).slice(0, 6)
      : []

  for (const card of popular) remaining.delete(card.key)
  const blocks: CatalogBlock[] = []

  if (popular.length) blocks.push({ id: 'popular', title: t('Popular'), cards: popular })
  if (remaining.size)
    blocks.push({
      id: 'more',
      title: t('More services'),
      cards: sortCards([...remaining.values()], sort),
    })
  const action =
    connected > apps.length
      ? { label: t('See all ({n})', { n: connected }), onClick: showConnected }
      : undefined

  return { apps, action, blocks }
}

export const RouteLabel = createContext<string | null>(null)

/** Identically named services can open different account managers. Preserve both actions. */
export function distinguishRoutes(blocks: CatalogBlock[]) {
  const names = new Map<string, Set<string>>()

  for (const { cards } of blocks) {
    for (const { name, key } of cards) {
      const keys = names.get(name) ?? new Set<string>()

      keys.add(key)
      names.set(name, keys)
    }
  }

  return blocks.map((block) => ({
    ...block,
    cards: block.cards.map((card) => {
      if ((names.get(card.name)?.size ?? 0) < 2) return card
      const label = Object.hasOwn(PERSONAL_CATEGORY, card.key)
        ? t('Personal account')
        : card.key.startsWith('plugins-')
          ? t('Mexerica Plugins')
          : card.source === 'native'
            ? t('Mexerica Native')
            : t('Connectors')

      return {
        ...card,
        node: createElement(RouteLabel.Provider, { key: card.key, value: label }, card.node),
      }
    }),
  }))
}
