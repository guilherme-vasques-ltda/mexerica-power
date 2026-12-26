import { useState } from 'react'

import { inView } from './browse-card'
import { accountsLines } from './catalog-card'

import type { CardSort, CardView } from './browse-card'
import type { CatalogConnection } from './contract'

/**
 * The tab picked over the Connectors grid and the order its cards take, with whether a service
 * has an account here and whether one is shared with the team.
 */
export function useCardView<S extends { slug: string; name: string; category: string | null }>({
  view,
  setView,
  connections,
  team,
  services,
  placed,
}: {
  view: CardView
  setView: (view: CardView) => void
  connections: readonly CatalogConnection[]
  /** The team's connections still in use. */
  team: readonly CatalogConnection[]
  services: readonly S[]
  /** The categories the grid has a section for; the other services go to "More services". */
  placed: ReadonlySet<string | null>
}) {
  const [list, setList] = useState(false)
  const [sort, setSort] = useState<CardSort>('default')
  const flags = (slug: string) => ({
    connected: [...connections, ...team].some(({ toolkit }) => toolkit === slug),
    shared: team.some(({ toolkit }) => toolkit === slug),
  })

  const shown = (list: readonly S[]) => list.filter(({ slug }) => inView(flags(slug), view))
  const byName = (a: S, b: S) => a.name.localeCompare(b.name)
  const allIn = (id: string) => services.filter(({ category }) => category === id).sort(byName)
  const allRest = services.filter(({ category }) => !placed.has(category)).sort(byName)

  return {
    view,
    setView,
    list,
    setList,
    sort,
    setSort,
    flags,
    /** A service's accounts for its card: the member's own, then the ones shared with the team. */
    linesOf: (slug: string) => [
      ...accountsLines(connections.filter(({ toolkit }) => toolkit === slug)),
      ...accountsLines(
        team.filter(({ toolkit }) => toolkit === slug),
        true,
      ),
    ],
    /** A category's services and the uncategorised ones, whatever the tab, for the counts. */
    allIn,
    allRest,
    /** The same, as the picked tab leaves them. */
    inCategory: (id: string) => shown(allIn(id)),
    rest: shown(allRest),
  }
}
