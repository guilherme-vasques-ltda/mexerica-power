import { queryOptions, useQuery } from '@tanstack/react-query'
import { useEffect, useMemo } from 'react'

import { api } from '../../api'
import { queryClient } from '../../lib/query/client'

import { readStoredIndex, saveStoredIndex } from './catalog-index-store'
import { warmingRetry } from './catalog-warming'
import { capabilitiesQuery, catalogKey } from './use-catalog'

import type { CatalogService } from './contract'

/** Leaves the app's own opening alone before reading the catalog ahead. */
const AHEAD_MS = 1000

/** How many pages a server that does not keep the whole list is read for, at most. */
const MAX_PAGES = 80

/**
 * Every service of the catalog, the one list the Connectors page filters, counts and searches on
 * this computer: one answer from a server that keeps it whole, page after page from one that does
 * not.
 */
const listQuery = (teamId: string) =>
  queryOptions({
    queryKey: [...catalogKey(teamId), 'index'],
    queryFn: async () => {
      const items: CatalogService[] = []
      let cursor: string | undefined

      for (let read = 0; read < MAX_PAGES; read++) {
        const page = await api.atlasCatalogServices({
          ...(cursor ? { cursor } : { all: true as const }),
          team: teamId,
        })

        items.push(...page.items)
        if (!page.nextCursor || page.nextCursor === cursor) break
        cursor = page.nextCursor
      }
      saveStoredIndex(teamId, items)

      return items
    },
    staleTime: 5 * 60 * 1000,
    ...warmingRetry,
  })

/** The last list this computer saw shows at once, and a fresh one is read behind it. */
export function useCatalogList(teamId: string, enabled: boolean) {
  const stored = useMemo(() => (enabled ? readStoredIndex(teamId) : null), [enabled, teamId])

  return useQuery(
    {
      ...listQuery(teamId),
      enabled,
      ...(stored ? { initialData: stored.items, initialDataUpdatedAt: stored.savedAt } : {}),
    },
    queryClient,
  )
}

/** On a computer that never saved the list, reads it soon after the app opens, before Connectors. */
export function useCatalogAhead(teamId: string | null) {
  useEffect(() => {
    if (!teamId) return
    const read = async () => {
      if (readStoredIndex(teamId)) return
      const caps = await queryClient.query(capabilitiesQuery(teamId))

      if (caps.connections) await queryClient.query(listQuery(teamId))
    }
    // A failure is not shown here: the page reads it again when it opens, and says so.
    const timer = setTimeout(() => void read().catch(() => {}), AHEAD_MS)

    return () => clearTimeout(timer)
  }, [teamId])
}
