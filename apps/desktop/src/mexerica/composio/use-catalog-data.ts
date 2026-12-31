import { useMemo, useState } from 'react'

import { useTeamRole } from '../../hooks/useTeamRole'
import { usePersonalCredentialsQuery } from '../../lib/query/account'
import { searchTerms } from '../../views/cloud/connector-suggestions'
import { hiddenNatives, useNativeNotReady } from '../native-readiness'
import { useAgendasCard } from '../agendas/use-agendas-card'
import { useMintlifySearchCard } from '../mintlify-search/use-mintlify-search-card'
import { useCalendly } from '../calendly/use-calendly'
import { useOfficialMcpCards } from '../official-mcp/use-official-mcp-cards'
import { useBoxAccountsCard } from '../box-accounts/use-box-accounts-card'
import { useOttoCard } from '../otto/use-otto-card'
import { useInboxCard } from '../personal-inbox/use-inbox-card'
import { useTodoistCard } from '../todoist/use-todoist-card'

import { categoryOf, categoryOrder } from './catalog-categories'
import { nativeKeyOf, nativesNotOffered, replacedByOfficial } from './catalog-dedupe'
import { catalogServiceText, queryCardDetail } from './catalog-text'
import { catalogStartRoute, isQueryCatalogCard, queryCatalogCards } from './contract'
import { SHOW_SETUP_SERVICES } from './setup-services'
import { readStoredCapabilities } from './catalog-index-store'
import {
  connectable,
  unreadable,
  useCatalogCapabilitiesQuery,
  useCatalogConnectionsQuery,
} from './use-catalog'
import { useCatalogList } from './use-catalog-list'
import { useCardView } from './use-card-view'
import { useTeamConnectionsQuery } from './use-team-connections'

import type { PluginCategoryId } from './catalog-categories'
import type { QueryCardId } from './catalog-text'
import type { CatalogService } from './contract'
import type { CatalogCategory, CatalogItem } from '../../views/addIntegrationCatalog'
import type { IntegrationPlatformRow } from '../../views/cloud/team-home-bind'

export type Service = Pick<CatalogService, 'slug' | 'name' | 'authState'> & {
  logoUrl?: string | null
  text: string
  category: PluginCategoryId | null
}

type Listed = Pick<CatalogService, 'slug' | 'name' | 'authState'> &
  Partial<Pick<CatalogService, 'logoUrl' | 'description' | 'category' | 'setupRequested'>>

const filed = <S extends Listed>(service: S) => ({
  ...service,
  text: catalogServiceText(service),
  category: categoryOf(service.slug, service.category),
})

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
  loading = false,
  showSetup = SHOW_SETUP_SERVICES,
}: {
  teamId: string
  filter: string
  catalog: readonly CatalogCategory[]
  /** The native connections. */
  rows: readonly IntegrationPlatformRow[]
  /** Those connections are still being read. */
  loading?: boolean
  /** Lists what still needs setup on the server; off by default. */
  showSetup?: boolean
}) {
  const capabilities = useCatalogCapabilitiesQuery(teamId)
  const remembered = useMemo(() => readStoredCapabilities(teamId), [teamId])
  const caps = capabilities.data ?? remembered ?? undefined
  const enabled = caps?.connections === true
  const isAdmin = useTeamRole(teamId) === 'ADMINISTRATOR'
  const terms = searchTerms(filter)
  const sharing = caps?.teamConnections === true
  const mine = useCatalogConnectionsQuery(teamId, enabled)
  const shared = useTeamConnectionsQuery(teamId, sharing)
  const connections = mine.data ?? []
  const team = (shared.data ?? []).filter(({ stopped }) => !stopped)
  const accountReads = [...(enabled ? [mine] : []), ...(sharing ? [shared] : [])]
  const accountNames = (key: string) =>
    [...connections, ...team]
      .filter(({ toolkit }) => toolkit === key || nativeKeyOf(toolkit) === key)
      .map(({ displayName }) => displayName)
      .join(' ')
  const [native, setNative] = useState<CatalogItem | null>(null)
  const matches = (words: string) => terms.every((term) => words.toLowerCase().includes(term))
  const otto = useOttoCard(teamId, matches)
  const boxAccounts = useBoxAccountsCard(teamId, matches)
  const official = useOfficialMcpCards(
    teamId,
    matches,
    otto.offered ? ['otto'] : [],
    terms.length > 0,
  )
  const agendas = useAgendasCard(teamId, matches)
  const todoist = useTodoistCard(teamId, matches)
  const inbox = useInboxCard(teamId, matches)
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
  const list = useCatalogList(teamId, enabled)
  // Filed once per list read: every render only filters it.
  const catalogued = useMemo(
    () =>
      (list.data ?? [])
        .filter(({ slug }) => !isQueryCatalogCard(slug))
        .filter((service) => showSetup || connectable(service, caps))
        .map((service) => ({ ...filed(service), connectable: connectable(service, caps) })),
    [list.data, caps, showSetup],
  )
  const titles = new Map<string | null, string>(order.map(({ id, title }) => [id, title]))
  const loaded = catalogued.filter(
    ({ slug, name, text, category }) =>
      !nativeKeyOf(slug, notReady) &&
      matches(`${name} ${slug} ${accountNames(slug)} ${text} ${titles.get(category) ?? ''}`),
  )
  const found = (slug: string) => list.data?.find((service) => service.slug === slug)
  const logoOf = (slug: string) => found(slug)?.logoUrl
  const cards = caps
    ? queryCatalogCards.filter(({ id, name }) =>
        matches(`${name} ${id} ${queryCardDetail(id)} ${accountNames(id)}`),
      )
    : []
  const startable = queryCatalogCards.filter(
    ({ id }) => enabled && !MCP_CARDS.has(id) && catalogStartRoute(id, caps),
  )
  const readable = cards.filter((card) => startable.includes(card) && !nativeKeys.has(card.id))
  const listed = new Set(catalogued.flatMap((row) => (row.connectable ? [row.slug] : [])))
  // An account keeps its card even when the catalog does not offer its service.
  const connectedOnly = [...new Map(connections.map((row) => [row.toolkit, row])).values()].filter(
    ({ toolkit, serviceName }) =>
      !listed.has(toolkit) &&
      !isQueryCatalogCard(toolkit) &&
      !nativeKeyOf(toolkit, notReady) &&
      matches(`${serviceName} ${toolkit} ${accountNames(toolkit)}`),
  )
  const services: Service[] = enabled
    ? [
        ...readable.map(({ id, name }) => ({
          ...filed({ slug: id, name, logoUrl: logoOf(id), authState: 'composio_managed' }),
          text: queryCardDetail(id),
        })),
        ...connectedOnly.map(({ toolkit, serviceName, key }) =>
          filed({
            slug: toolkit,
            name: serviceName,
            authState: key ? 'personal_key' : 'composio_managed',
          }),
        ),
        ...loaded.filter((service) => service.connectable),
      ]
    : []
  const admin = enabled && isAdmin && showSetup
  const pending = admin ? loaded.filter((service) => !service.connectable) : []
  const adminCards = admin
    ? cards.filter((card) => !startable.includes(card)).map(({ id }) => id)
    : []
  const tabs = useCardView({ connections, team, services, order })
  const credentials = usePersonalCredentialsQuery()
  const cardReads = [official, agendas, otto, todoist, inbox, boxAccounts].map(({ read }) => read)
  const reads = [capabilities, credentials, ...accountReads, ...cardReads]

  return {
    capabilities,
    terms,
    connections,
    setNative,
    notReady,
    order,
    list,
    accountReads,
    startable,
    tabs,
    /** A service of the catalog the member can connect. */
    offered: (slug: string) => {
      const service = found(slug)

      return service && connectable(service, caps) ? service : null
    },
    state: {
      caps,
      enabled,
      native,
      otto,
      boxAccounts,
      official,
      agendas,
      todoist,
      inbox,
      mintlify,
      /** The whole list is at hand, so the categories can count it. */
      complete: list.data !== undefined,
      searching: enabled && list.isPending && list.isFetching,
      /** Every account was read, so a service without one is really not connected. */
      accountsKnown:
        capabilities.data !== undefined && accountReads.every(({ data }) => data !== undefined),
      accountsFailed: accountReads.some(unreadable),
      /** Accounts of any origin are still on their way. */
      arriving: loading || reads.some(({ isLoading }) => isLoading),
      /** Every origin answered, so the connected cards are all of them. */
      allRead: !loading && reads.every(({ data }) => data !== undefined),
      logoOf,
      services,
      pending,
      adminCards,
      accountNames,
    },
  }
}
