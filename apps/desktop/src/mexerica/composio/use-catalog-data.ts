import { useState } from 'react'

import { useDebouncedValue } from '../../components/agent/panel/historyPageHooks'
import { useTeamRole } from '../../hooks/useTeamRole'
import { searchTerms } from '../../views/cloud/connector-suggestions'
import { hiddenNatives, useNativeNotReady } from '../native-readiness'
import { useAgendasCard } from '../agendas/use-agendas-card'
import { useMintlifySearchCard } from '../mintlify-search/use-mintlify-search-card'
import { useCalendly } from '../calendly/use-calendly'
import { useOfficialMcpCards } from '../official-mcp/use-official-mcp-cards'
import { useBoxAccountsCard } from '../box-accounts/use-box-accounts-card'
import { useOttoCard } from '../otto/use-otto-card'
import { useTodoistCard } from '../todoist/use-todoist-card'

import { catalogFeed, remoteQuery } from './catalog-feed'
import { categoryFilter } from './catalog-pick'
import { categoryOf, categoryOrder } from './catalog-categories'
import { nativeKeyOf, nativesNotOffered, replacedByOfficial } from './catalog-dedupe'
import { catalogServiceText, queryCardDetail } from './catalog-text'
import { catalogStartRoute, isQueryCatalogCard, queryCatalogCards } from './contract'
import { SHOW_SETUP_SERVICES } from './setup-services'
import { connectable, useCatalogSource } from './use-catalog-source'
import { useCatalogCapabilitiesQuery, useCatalogConnections } from './use-catalog'
import { useCardView } from './use-card-view'
import { useTeamConnections } from './use-team-connections'

import type { CardView } from './browse-card'
import type { CardOrigin } from './card-source'
import type { PluginCategoryId } from './catalog-categories'
import type { CategoryPick } from './catalog-pick'
import type { QueryCardId } from './catalog-text'
import type { CatalogService } from './contract'
import type { CatalogCategory, CatalogItem } from '../../views/addIntegrationCatalog'
import type { IntegrationPlatformRow } from '../../views/cloud/team-home-bind'

export type Service = Pick<CatalogService, 'slug' | 'name' | 'authState'> & {
  logoUrl?: string | null
  text: string
  category: PluginCategoryId | null
}

const MCP_CARDS: ReadonlySet<QueryCardId> = new Set(['context7', 'firecrawl'])

/**
 * The Mexerica Plugins catalog inside the Connectors grid: each service the grid has no card for,
 * filed in its category and filtered by the same search. A server that does not announce the
 * catalog gets nothing here.
 */
export function useCatalogData({
  teamId,
  filter,
  catalog,
  rows,
  showSetup = SHOW_SETUP_SERVICES,
}: {
  teamId: string
  filter: string
  catalog: readonly CatalogCategory[]
  /** The native connections. */
  rows: readonly IntegrationPlatformRow[]
  /** Lists what still needs setup on the server; off by default. */
  showSetup?: boolean
}) {
  const capabilities = useCatalogCapabilitiesQuery(teamId)
  const caps = capabilities.data
  const enabled = caps?.connections === true
  const isAdmin = useTeamRole(teamId) === 'ADMINISTRATOR'
  const terms = searchTerms(filter)
  const query = filter.trim()
  const debouncedQuery = useDebouncedValue(query, 120)
  const waitingToSearch = query !== '' && query !== debouncedQuery
  const connections = useCatalogConnections(teamId, enabled) ?? []
  const team = (useTeamConnections(teamId, caps?.teamConnections === true) ?? []).filter(
    ({ stopped }) => !stopped,
  )
  const accountNames = (key: string) =>
    [...connections, ...team]
      .filter(({ toolkit }) => toolkit === key || nativeKeyOf(toolkit) === key)
      .map(({ displayName }) => displayName)
      .join(' ')
  const [view, setView] = useState<CardView>('all')
  const [picked, setPicked] = useState<CategoryPick | null>(null)
  const [origin, setOrigin] = useState<CardOrigin>('all')
  const [native, setNative] = useState<CatalogItem | null>(null)
  const matches = (words: string) => terms.every((term) => words.toLowerCase().includes(term))
  const otto = useOttoCard(teamId, matches)
  const boxAccounts = useBoxAccountsCard(teamId, matches)
  const official = useOfficialMcpCards(teamId, matches, otto.offered ? ['otto'] : [], query !== '')
  const agendas = useAgendasCard(teamId, matches)
  const todoist = useTodoistCard(teamId, matches)
  const mintlify = useMintlifySearchCard(caps, rows, matches)
  const calendly = useCalendly(teamId).data
  const nativeKeys = new Set(catalog.flatMap(({ items }) => items.map(({ key }) => key as string)))
  const offered = new Set([
    ...nativeKeys,
    ...official.providers.filter(({ available }) => available).map(({ id }) => id),
    ...(agendas.state && calendly?.available ? ['calendly'] : []),
    ...(todoist.offered ? ['todoist'] : []),
  ])
  const unready = hiddenNatives(useNativeNotReady(), new Set(rows.map((row) => row.provider)))
  // An official connector stands for its service even where the older native card cannot connect.
  const replaced = replacedByOfficial(official.providers)
  const notReady = new Set(
    [...unready, ...nativesNotOffered(offered)].filter((key) => !replaced.has(key)),
  )
  const order = categoryOrder(catalog)
  const matchLocal = (service: CatalogService) =>
    !terms.length ||
    matches(
      `${service.name} ${service.slug} ${accountNames(service.slug)} ${catalogServiceText(service)} ${order.find((c) => c.id === categoryOf(service.slug, service.category))?.title ?? ''}`,
    )
  const source = useCatalogSource({
    matchLocal,
    teamId,
    caps,
    search: query && debouncedQuery,
    waitingToSearch,
    remote: remoteQuery({ order, notReady, picked, view, connections, team }),
  })
  const { indexed, complete, searching, all, google } = source
  const logoOf = (slug: string) => all.find((service) => service.slug === slug)?.logoUrl
  const loaded = all.filter(
    (service) =>
      !isQueryCatalogCard(service.slug) &&
      !nativeKeyOf(service.slug, notReady) &&
      (!indexed || matchLocal(service)),
  )
  const cards = caps
    ? queryCatalogCards.filter(({ id, name }) =>
        matches(`${name} ${id} ${queryCardDetail(id)} ${accountNames(id)}`),
      )
    : []
  const startable = queryCatalogCards.filter(
    ({ id }) => enabled && !MCP_CARDS.has(id) && catalogStartRoute(id, caps),
  )
  const readable = cards.filter((card) => startable.includes(card) && !nativeKeys.has(card.id))
  const listed = new Set(loaded.map(({ slug }) => slug))
  const connectedOnly = [...new Map(connections.map((row) => [row.toolkit, row])).values()].filter(
    ({ toolkit, serviceName }) =>
      !source.paging &&
      !listed.has(toolkit) &&
      !isQueryCatalogCard(toolkit) &&
      !nativeKeyOf(toolkit, notReady) &&
      matches(`${serviceName} ${toolkit} ${accountNames(toolkit)}`),
  )
  const filed = (service: Omit<Service, 'category'> & { category?: string }): Service => ({
    ...service,
    category: categoryOf(service.slug, service.category),
  })
  const services: Service[] = enabled
    ? [
        ...readable.map(({ id, name }) =>
          filed({
            slug: id,
            name,
            logoUrl: logoOf(id),
            authState: 'composio_managed',
            text: queryCardDetail(id),
          }),
        ),
        ...connectedOnly.map(({ toolkit, serviceName, key }) => {
          const authState = key ? ('personal_key' as const) : ('composio_managed' as const)

          return filed({
            slug: toolkit,
            name: serviceName,
            authState,
            text: catalogServiceText({ slug: toolkit, authState }),
          })
        }),
        ...loaded
          .filter((service) => connectable(service, caps))
          .map((service) => filed({ ...service, text: catalogServiceText(service) })),
      ]
    : []
  const popular = enabled
    ? source.popular
        .filter((service) => connectable(service, caps) && !nativeKeyOf(service.slug, notReady))
        .map((service) => filed({ ...service, text: catalogServiceText(service) }))
    : []
  const admin = enabled && isAdmin && showSetup
  const pending = admin ? loaded.filter((service) => !connectable(service, caps)) : []
  const adminCards = admin
    ? cards.filter((card) => !startable.includes(card)).map(({ id }) => id)
    : []
  const placed = new Set<PluginCategoryId | null>(order.map(({ id }) => id))
  const tabs = useCardView({ view, setView, connections, team, services, placed })
  const { inCategory, rest } = tabs
  const filterState = categoryFilter({ picked, rest, inCategory })
  const feed = catalogFeed({ source, services, ...tabs, order, picked })

  return {
    capabilities,
    terms,
    connections,
    setNative,
    notReady,
    order,
    source,
    google,
    startable,
    tabs,
    feed,
    state: {
      caps,
      enabled,
      waitingToSearch,
      picked,
      pick: setPicked,
      origin,
      setOrigin,
      native,
      otto,
      boxAccounts,
      official,
      agendas,
      todoist,
      mintlify,
      complete,
      searching,
      logoOf,
      services,
      popular,
      pending,
      adminCards,
      ...filterState,
      accountNames,
    },
  }
}
