import { useCatalogIndex, useCatalogServicePages, useCatalogServices } from './use-catalog'

import type { CatalogCapabilities, CatalogService } from './contract'

export const connectable = (service: CatalogService, caps: CatalogCapabilities | undefined) =>
  service.authState === 'composio_managed' ||
  (caps?.genericKeys === true && service.authState === 'personal_key')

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
 * or, on a server without it or when that list fails, page by page with the search sent along.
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
  const pages = useCatalogServicePages(teamId, search, paged && !waitingToSearch)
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
    pages,
    searching:
      (paged && (waitingToSearch || (pages.isPending && pages.isFetching))) ||
      (indexOn && !indexed && index.isFetching),
    all:
      indexed ?? (waitingToSearch ? [] : (pages.data?.pages.flatMap((page) => page.items) ?? [])),
    /** A Google service the catalog offers, when it can be connected. */
    google: (slug: string) => (indexed ? fromIndex(slug) : (looked[slug] ?? null)),
  }
}
