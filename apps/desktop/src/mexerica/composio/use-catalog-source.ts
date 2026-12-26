import { useContext } from 'react'
import { CategorySlot } from '../catalog-hub/category-slot'
import { useQuery } from '@tanstack/react-query'

import { api } from '../../api'
import { queryClient } from '../../lib/query/client'

import { catalogKey, useCatalogIndex, useCatalogServices } from './use-catalog'
import { FIRST_LOOK, POPULAR_KEYS } from './catalog-popular'
import { useCatalogCounts, useCatalogPages, useCatalogPick } from './use-catalog-pages'

import type { CardView } from './browse-card'
import type { CatalogCapabilities, CatalogService } from './contract'
import type { CatalogPageQuery } from './pages-contract'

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

type Stream = {
  /** More of the list is on the server, read when the grid scrolls near its end. */
  hasNext: boolean
  fetchNext: () => void
}

/**
 * Where the grid reads the catalog from: a page at a time by category, with the server's counts
 * (`pages`); else the whole list the server keeps (`index`), searched here; else, on a server
 * without either or when that list fails, every page of it with the search sent along.
 */
export function useCatalogSource({
  teamId,
  caps,
  search,
  waitingToSearch,
  remote,
  matchLocal,
}: {
  teamId: string
  caps: CatalogCapabilities | undefined
  search: string
  waitingToSearch: boolean
  matchLocal: (service: CatalogService) => boolean
  /** What the paged server reads: the picked category and the services the tab keeps. */
  remote: Omit<CatalogPageQuery, 'cursor' | 'q'> & {
    views: Record<CardView, readonly string[] | undefined>
  }
}) {
  const enabled = caps?.connections === true
  const pagesOn = enabled && caps.pages === true
  const indexOn = enabled && !pagesOn && caps.index === true
  const index = useCatalogIndex(teamId, indexOn)
  const indexed = indexOn ? index.data : undefined
  const paged = enabled && !pagesOn && !indexed && (!indexOn || index.isError)
  const list = useCatalogServiceList(teamId, search, paged && !waitingToSearch)
  const desktop = useContext(CategorySlot) !== undefined
  // Read visible accounts separately so even a service on a later page can appear at the top.
  const only = remote.views.connected ?? []
  const pinned = useCatalogPick(
    teamId,
    { order: remote.order, hide: remote.hide, only },
    desktop && pagesOn && only.length > 0,
  )
  const accounts =
    desktop && pagesOn && only.length
      ? (pinned.data?.items ?? []).filter(
          (service) =>
            only.includes(service.slug) && connectable(service, caps) && matchLocal(service),
        )
      : []
  const base = {
    q: search,
    order: remote.order,
    hide: search ? [...remote.hide, ...accounts.map((service) => service.slug)] : remote.hide,
  }
  /**
   * The first look: no search, no category and every card. A server with the preview sends each
   * category's first few in one answer and the grid offers "See all"; the rest stays on it.
   */
  const previewAvailable =
    pagesOn &&
    caps?.preview === true &&
    !search &&
    !waitingToSearch &&
    remote.category === undefined &&
    remote.only === undefined
  const firstLook = previewAvailable && !desktop
  const preview = useCatalogPick(
    teamId,
    { order: remote.order, hide: remote.hide, per: FIRST_LOOK },
    firstLook,
  )
  const popular = useCatalogPick(
    teamId,
    { order: remote.order, hide: remote.hide, only: POPULAR_KEYS },
    previewAvailable,
  )
  const pages = useCatalogPages(
    teamId,
    { ...base, category: remote.category, only: remote.only },
    pagesOn && !firstLook && !waitingToSearch && remote.only?.length !== 0,
  )
  const counted = (only: readonly string[] | undefined) =>
    pagesOn && !waitingToSearch && only?.length !== 0
  const counts = {
    all: useCatalogCounts(teamId, base, counted(remote.views.all)),
    connected: useCatalogCounts(
      teamId,
      { ...base, only: remote.views.connected },
      counted(remote.views.connected),
    ),
    shared: useCatalogCounts(
      teamId,
      { ...base, only: remote.views.shared },
      counted(remote.views.shared),
    ),
  }
  const looked: Record<string, CatalogService | null> = {
    gmail: useGoogleService(teamId, 'gmail', paged || pagesOn, caps),
    googlecalendar: useGoogleService(teamId, 'googlecalendar', paged || pagesOn, caps),
    googledrive: useGoogleService(teamId, 'googledrive', paged || pagesOn, caps),
  }
  const fromIndex = (slug: string) => {
    const found = indexed?.find((service) => service.slug === slug)

    return found && connectable(found, caps) ? found : null
  }
  const loadedPages = remote.only?.length === 0 ? [] : (pages.data?.pages ?? [])
  const stream: Stream = firstLook
    ? { hasNext: preview.isPending, fetchNext: () => {} }
    : pagesOn
      ? {
          hasNext:
            remote.only?.length !== 0 && !pages.isError && (pages.hasNextPage || pages.isPending),
          fetchNext: () => {
            if (pages.hasNextPage) void pages.fetchNextPage({ cancelRefetch: false })
          },
        }
      : { hasNext: false, fetchNext: () => {} }

  // Disabled queries can retain an earlier error while a search or tab changes.
  const failed = [pages, preview, list, pinned, ...Object.values(counts)].filter(
    (result) => result.isEnabled && result.isError,
  )

  return {
    failed: failed.length > 0,
    retry: () => {
      for (const result of failed) void result.refetch({ cancelRefetch: false })
    },
    indexed,
    /** Each category shows its first few, with the rest behind "See all". */
    firstLook,
    /** The popular services the server has, for the row before the categories. */
    popular: previewAvailable ? (popular.data?.items ?? []) : [],
    /** Whether the server pages the catalog and counts it. */
    local: search ? accounts : [],
    paging: pagesOn,
    /** The server's count of a category's services in a tab; undefined until it answers. */
    serverCount: (view: CardView, id: string) => {
      if (remote.views[view]?.length === 0) return 0
      const data = counts[view].data

      return data ? (data.categories[id] ?? 0) : undefined
    },
    stream,
    /** Whether every service the server has is at hand, so the categories can count them. */
    complete:
      indexed !== undefined ||
      (paged && !waitingToSearch && list.data !== undefined) ||
      (pagesOn && !waitingToSearch && counts.all.data != null),
    searching:
      (paged && (waitingToSearch || (list.isPending && list.isFetching))) ||
      (firstLook && preview.isPending && preview.isFetching) ||
      (pagesOn && !firstLook && (waitingToSearch || (pages.isPending && pages.isFetching))) ||
      (indexOn && !indexed && index.isFetching),
    all: firstLook
      ? (preview.data?.items ?? [])
      : pagesOn
        ? [
            ...new Map(
              [...loadedPages.flatMap((page) => page.items), ...accounts].map((service) => [
                service.slug,
                service,
              ]),
            ).values(),
          ]
        : (indexed ?? (waitingToSearch ? [] : (list.data ?? []))),
    /** A Google service the catalog offers, when it can be connected. */
    google: (slug: string) => (indexed ? fromIndex(slug) : (looked[slug] ?? null)),
  }
}
