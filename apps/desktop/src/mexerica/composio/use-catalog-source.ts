import { useQuery } from '@tanstack/react-query'

import { api } from '../../api'
import { queryClient } from '../../lib/query/client'

import { catalogKey, useCatalogIndex, useCatalogServices } from './use-catalog'

import type { CatalogCapabilities, CatalogService } from './contract'

export const connectable = (service: CatalogService, caps: CatalogCapabilities | undefined) =>
  service.authState === 'composio_managed' ||
  (caps?.genericKeys === true && service.authState === 'personal_key')

/** How many pages a server without the whole list is read for, at most, to fill the grid. */
const MAX_PAGES = 80

/**
 * Every page of the catalog the server holds for a search, read one after another before the grid
 * shows them, for a server that does not keep the whole list (`index`). The categories and their
 * counts then hold everything from the first look, with nothing left behind a "Show more".
 */
function useCatalogServiceList(teamId: string, q: string, enabled = true) {
  return useQuery(
    {
      enabled,
      queryKey: [...catalogKey(teamId), 'service-list', q],
      queryFn: async () => {
        const items: CatalogService[] = []
        let cursor: string | undefined

        for (let read = 0; read < MAX_PAGES; read++) {
          const page = await api.atlasCatalogServices({ q, cursor, team: teamId })

          items.push(...page.items)
          if (!page.nextCursor || page.nextCursor === cursor) break
          cursor = page.nextCursor
        }

        return items
      },
      staleTime: 60 * 1000,
    },
    queryClient,
  )
}

export function useGoogleService(
  teamId: string,
  slug: string,
  enabled: boolean,
  caps?: CatalogCapabilities,
) {
  const found = useCatalogServices(teamId, slug, undefined, enabled).data?.items.find(
    (service) => service.slug === slug,
  )

  return found && connectable(found, caps) ? found : null
}

/**
 * Where the grid reads the catalog from: the whole list the server keeps (`index`), searched here,
 * or, on a server without it or when that list fails, every page of it with the search sent along.
 */
export function useCatalogSource({
  teamId,
  caps,
  search,
  waitingToSearch,
}: {
  teamId: string
  caps: CatalogCapabilities | undefined
  search: string
  waitingToSearch: boolean
}) {
  const enabled = caps?.connections === true
  const indexOn = enabled && caps.index === true
  const index = useCatalogIndex(teamId, indexOn)
  const indexed = indexOn ? index.data : undefined
  const paged = enabled && !indexed && (!indexOn || index.isError)
  const list = useCatalogServiceList(teamId, search, paged && !waitingToSearch)
  const looked: Record<string, CatalogService | null> = {
    gmail: useGoogleService(teamId, 'gmail', paged, caps),
    googlecalendar: useGoogleService(teamId, 'googlecalendar', paged, caps),
    googledrive: useGoogleService(teamId, 'googledrive', paged, caps),
  }
  const fromIndex = (slug: string) => {
    const found = indexed?.find((service) => service.slug === slug)

    return found && connectable(found, caps) ? found : null
  }

  return {
    indexed,
    /** Whether every service the server has is at hand, so the categories can count them. */
    complete: indexed !== undefined || (paged && !waitingToSearch && list.data !== undefined),
    searching:
      (paged && (waitingToSearch || (list.isPending && list.isFetching))) ||
      (indexOn && !indexed && index.isFetching),
    all: indexed ?? (waitingToSearch ? [] : (list.data ?? [])),
    /** A Google service the catalog offers, when it can be connected. */
    google: (slug: string) => (indexed ? fromIndex(slug) : (looked[slug] ?? null)),
  }
}
