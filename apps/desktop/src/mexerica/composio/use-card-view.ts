import { useState } from 'react'

import { inView } from './browse-card'
import { accountsLines } from './catalog-card'

import type { CardSort, CardView } from './browse-card'
import type { CardOrigin } from './card-source'
import type { CategoryPick, PluginCategoryId } from './catalog-categories'
import type { CatalogConnection } from './contract'

type Filed = { slug: string; name: string; category: PluginCategoryId | null }

/**
 * What the person picked over the Connectors grid (tab, category, origin, order and layout) and
 * what it leaves of the catalog's services, each filed in its category and marked with whether it
 * has an account here and whether one is shared with the team.
 */
export function useCardView<S extends Filed>({
  connections,
  team,
  services,
  order,
}: {
  connections: readonly CatalogConnection[]
  /** The team's connections still in use. */
  team: readonly CatalogConnection[]
  services: readonly S[]
  /** The categories the grid has a section for; the other services go to "More services". */
  order: readonly { id: PluginCategoryId }[]
}) {
  const [view, setView] = useState<CardView>('all')
  const [picked, pick] = useState<CategoryPick | null>(null)
  const [origin, setOrigin] = useState<CardOrigin>('all')
  const [list, setList] = useState(false)
  const [sort, setSort] = useState<CardSort>('default')
  const mine = new Set(connections.map(({ toolkit }) => toolkit))
  const shared = new Set(team.map(({ toolkit }) => toolkit))
  const flags = (slug: string) => ({
    connected: mine.has(slug) || shared.has(slug),
    shared: shared.has(slug),
  })
  const filed = new Map<CategoryPick, S[]>(order.map(({ id }) => [id, []]))
  const rest: S[] = []

  for (const service of services)
    ((service.category && filed.get(service.category)) ?? rest).push(service)
  filed.set('more', rest)
  for (const group of filed.values()) group.sort((a, b) => a.name.localeCompare(b.name))
  const servicesIn = (id: CategoryPick, tab: CardView = view) =>
    (filed.get(id) ?? []).filter(({ slug }) => inView(flags(slug), tab))

  return {
    view,
    setView,
    picked,
    pick,
    origin,
    setOrigin,
    list,
    setList,
    sort,
    setSort,
    flags,
    /** A category's services in a tab, the picked one unless said, sorted by name. */
    servicesIn,
    /** A service's accounts for its card: the member's own, then the ones shared with the team. */
    linesOf: (slug: string) => [
      ...accountsLines(connections.filter(({ toolkit }) => toolkit === slug)),
      ...accountsLines(
        team.filter(({ toolkit }) => toolkit === slug),
        true,
      ),
    ],
  }
}
