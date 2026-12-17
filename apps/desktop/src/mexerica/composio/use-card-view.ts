import { useState } from 'react'

import { inView } from './browse-card'
import { useTeamConnections } from './use-team-connections'

import type { CardSort, CardView } from './browse-card'
import type { CatalogConnection } from './contract'

/**
 * The tab picked over the Connectors grid and the order its cards take, with whether a service
 * has an account here and whether one is shared with the team.
 */
export function useCardView<S extends { slug: string; name: string; category: string | null }>({
  teamId,
  teamConnections,
  connections,
  services,
  placed,
}: {
  teamId: string
  teamConnections: boolean
  connections: readonly CatalogConnection[]
  services: readonly S[]
  /** The categories the grid has a section for; the other services go to "More services". */
  placed: ReadonlySet<string | null>
}) {
  const [view, setView] = useState<CardView>('all')
  const [sort, setSort] = useState<CardSort>('default')
  const rows = useTeamConnections(teamId, teamConnections) ?? []
  const shared = new Set(rows.filter(({ stopped }) => !stopped).map(({ toolkit }) => toolkit))
  const flags = (slug: string) => ({
    connected: connections.some(({ toolkit }) => toolkit === slug),
    shared: shared.has(slug),
  })

  const shown = (list: readonly S[]) => list.filter(({ slug }) => inView(flags(slug), view))
  const byName = (a: S, b: S) => a.name.localeCompare(b.name)
  const allIn = (id: string) => services.filter(({ category }) => category === id).sort(byName)
  const allRest = services.filter(({ category }) => !placed.has(category)).sort(byName)

  return {
    view,
    setView,
    sort,
    setSort,
    flags,
    /** A category's services and the uncategorised ones, whatever the tab, for the counts. */
    allIn,
    allRest,
    /** The same, as the picked tab leaves them. */
    inCategory: (id: string) => shown(allIn(id)),
    rest: shown(allRest),
  }
}
