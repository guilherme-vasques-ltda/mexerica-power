/* eslint-disable max-lines -- the file was at the limit; the official connectors add their lines */
import { useState } from 'react'

import { useDebouncedValue } from '../../components/agent/panel/historyPageHooks'
import { useTeamRole } from '../../hooks/useTeamRole'
import { t } from '../../i18n'
import { searchTerms } from '../../views/cloud/connector-suggestions'
import { usePersonalCredentials } from '../../views/cloud/use-personal-credentials'
import { credentialsFor } from '../../views/settings/personalAccounts'
import { nameOf } from '../../views/settings/personalCredentials'
import { hiddenNatives, useNativeNotReady } from '../native-readiness'
import { useAgendasCard } from '../agendas/use-agendas-card'
import { useMintlifySearchCard } from '../mintlify-search/use-mintlify-search-card'
import { useCalendly } from '../calendly/use-calendly'
import { useOfficialMcpCards } from '../official-mcp/use-official-mcp-cards'
import { useBoxAccountsCard } from '../box-accounts/use-box-accounts-card'
import { useOttoCard } from '../otto/use-otto-card'
import { TodoistMark } from '../todoist/TodoistLogo'
import { useTodoistCard } from '../todoist/use-todoist-card'

import { catalogCardState } from './catalog-card'
import { catalogFeed, remoteQuery } from './catalog-feed'
import { categoryFilter } from './catalog-pick'
import { categoryOf, categoryOrder } from './catalog-categories'
import {
  googleSlugOf,
  nativeKeyOf,
  nativeSlugs,
  nativesNotOffered,
  replacedByOfficial,
} from './catalog-dedupe'
import { catalogServiceText, queryCardDetail } from './catalog-text'
import { ConnectionLogo } from './ConnectionLogo'
import { catalogStartRoute, isQueryCatalogCard, queryCatalogCards } from './contract'
import { withoutMovedCopies } from './moved-copies'
import { SHOW_SETUP_SERVICES } from './setup-services'
import { connectable, useCatalogSource } from './use-catalog-source'
import {
  useCatalogCapabilitiesQuery,
  useCatalogConnections,
  useStartCatalogConnection,
} from './use-catalog'
import { ownAccounts } from './browse-card'
import { useCardView } from './use-card-view'
import { useTeamConnections } from './use-team-connections'

import type { BotAccessChoice } from '../../../shared/mexerica/bot-access'
import type { CardView, WithAccounts } from './browse-card'
import type { CardOrigin } from './card-source'
import type { PluginCategoryId } from './catalog-categories'
import type { CategoryPick } from './catalog-pick'
import type { QueryCardId } from './catalog-text'
import type { CatalogAuthState, CatalogService } from './contract'
import type { PersonalCredentialProvider } from '../../types'
import type { CatalogCategory, CatalogItem } from '../../views/addIntegrationCatalog'
import type { ExtraSuggestion } from '../../views/cloud/connector-search'
import type { IntegrationPlatformRow } from '../../views/cloud/team-home-bind'

type Service = Pick<CatalogService, 'slug' | 'name' | 'authState'> & {
  logoUrl?: string | null
  text: string
  category: PluginCategoryId | null
}
type Detail = { slug: string; name: string; key: boolean; native?: () => void }

export type { CategoryPick } from './catalog-pick'
export { useGoogleService } from './use-catalog-source'

const MCP_CARDS: ReadonlySet<QueryCardId> = new Set(['context7', 'firecrawl'])
const SUGGESTION_LIMIT = 5

/**
 * The Mexerica Plugins catalog inside the Connectors grid: each service the grid has no card for,
 * filed in its category and filtered by the same search. A server that does not announce the
 * catalog gets nothing here.
 */
export function useCatalogGrid({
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
  const source = useCatalogSource({
    teamId,
    caps,
    search: query && debouncedQuery,
    waitingToSearch,
    remote: remoteQuery({ order, notReady, picked, view, connections, team }),
  })
  const { indexed, complete, searching, all, google } = source
  const start = useStartCatalogConnection(teamId)
  const { credentials, googleClient } = usePersonalCredentials(teamId)
  const [detail, setDetail] = useState<Detail | null>(null)
  const logoOf = (slug: string) => all.find((service) => service.slug === slug)?.logoUrl
  const loaded = all.filter(
    ({ slug, name }) =>
      !isQueryCatalogCard(slug) &&
      !nativeKeyOf(slug, notReady) &&
      (!indexed || matches(`${name} ${slug}`)),
  )
  const cards = caps ? queryCatalogCards.filter(({ id, name }) => matches(`${name} ${id}`)) : []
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
      matches(`${serviceName} ${toolkit}`),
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

  const accountsOf = (slug: string) => connections.filter(({ toolkit }) => toolkit === slug)
  const connect = (
    slug: string,
    authState: CatalogAuthState,
    bots?: BotAccessChoice,
    onStarted?: () => void,
  ) =>
    start.mutate(
      {
        toolkit: slug,
        ...(authState === 'personal_key' ? { key: true as const } : {}),
        ...(bots ? { bots } : {}),
      },
      { onSuccess: onStarted },
    )
  /** A click only opens the service's page; connecting is asked for there. */
  const open = (service: Pick<Service, 'slug' | 'name' | 'authState'>) =>
    setDetail({ slug: service.slug, name: service.name, key: service.authState === 'personal_key' })
  /** The catalog slug holding the accounts of a native card's service: its own or an alias. */
  const serviceOf = (key: string) =>
    [key, ...nativeSlugs().filter((slug) => nativeKeyOf(slug) === key)].find(
      (slug) => tabs.flags(slug).connected,
    ) ?? key
  /** A native card's detail with its Mexerica Plugins accounts and the way into the native one. */
  const openBoth = (slug: string, name: string, native: () => void) =>
    setDetail({ slug, name, key: accountsOf(slug).some(({ key }) => key === true), native })
  /**
   * A card outside the native list (official, Calendars), which also carries its service's catalog
   * accounts when it stands for the catalog card.
   */
  const withAccounts: WithAccounts = (slug, name, own, native) =>
    nativeKeyOf(slug, notReady)
      ? {
          summary: summary(slug, own),
          shared: tabs.flags(slug).shared,
          open: accountsOf(slug).length > 0 ? () => openBoth(slug, name, native) : native,
        }
      : ownAccounts(slug, name, own, native)
  const readOnly = (key: string) =>
    startable.find(({ id }) => id === key) ?? (accountsOf(key).length > 0 ? { id: key } : null)

  /**
   * A native card's click opens its page, never the form that connects it. When Mexerica Plugins
   * also reaches the service, that page offers both ways in.
   */
  const activate = (
    item: CatalogItem,
    personal: PersonalCredentialProvider | null,
    openPersonal: (provider: PersonalCredentialProvider) => void,
  ) => {
    const native = () => (personal ? openPersonal(personal) : setNative(item))
    const slug = serviceOf(item.key)

    return readOnly(slug) ? () => openBoth(slug, item.name, native) : native
  }

  /** A native card's state, counting the accounts connected through Mexerica Plugins too. */
  const summary = (key: string, base: { text: string; attention: boolean } | null) =>
    base ?? (enabled ? catalogCardState(tabs.linesOf(serviceOf(key))).summary : null)
  /** A Google service connects through Mexerica Plugins unless only the direct path can. */
  const googleRoute = (provider: PersonalCredentialProvider) => {
    const slug = googleSlugOf(provider)

    if (!enabled || !slug) return null
    const service = google(slug)
    const plugin = accountsOf(slug)

    if (!service && plugin.length === 0) return null

    return {
      slug,
      service,
      plugin,
      direct: withoutMovedCopies(credentialsFor(credentials, provider, teamId), plugin),
    }
  }

  /** A search result for a Google account handled here; false leaves it to the direct path. */
  const pickPersonal = (provider: PersonalCredentialProvider) => {
    const route = googleRoute(provider)

    if (!route || credentials === null || route.direct.length > 0) return false
    setDetail({ slug: route.slug, name: nameOf(provider), key: false })

    return true
  }
  const ownSuggestions: ExtraSuggestion[] =
    terms.length > 0 && todoist.shown
      ? [
          {
            key: 'mexerica-todoist',
            name: 'Todoist',
            logo: <TodoistMark size={16} />,
            subtitle: t('Mexerica Native'),
            status:
              todoist.state?.bots || todoist.state?.sync.account || summary('todoist', null)
                ? t('Connected')
                : t('Connect'),
            pick: () => todoist.setOpen(true),
          },
        ]
      : []
  const suggestions = (terms.length > 0 ? services.slice(0, SUGGESTION_LIMIT) : []).map(
    (service): ExtraSuggestion => ({
      key: `plugins-${service.slug}`,
      name: service.name,
      logo: (
        <ConnectionLogo
          teamId={teamId}
          toolkit={service.slug}
          name={service.name}
          logoUrl={service.logoUrl}
          size={16}
        />
      ),
      subtitle: t('Mexerica Plugins'),
      status: accountsOf(service.slug).length > 0 ? t('Connected') : t('Connect'),
      pick: () => open(service),
    }),
  )

  return {
    teamId,
    caps,
    enabled,
    services,
    complete,
    picked,
    pick: setPicked,
    /** The one origin the grid keeps, or every card. */
    origin,
    setOrigin,
    /** The native connector whose page is open. */
    native,
    closeNative: () => setNative(null),
    googleClient,
    /** Part of the catalog could not be read now; what is missing is unknown, not unavailable. */
    unchecked: capabilities.isError || official.failed,
    recheck: () => {
      if (capabilities.isError) void capabilities.refetch()
      if (official.failed) official.retry()
    },
    ...tabs,
    ...filterState,
    pending,
    adminCards,
    /** The official connectors the person signs in to with their own account (MEP-1032). */
    official,
    /** The Calendars card: Google accounts and calendars by link (MEP-1073, MEP-1074). */
    agendas,
    /** The Otto card: posts for X, LinkedIn and Threads with the person's key (MEP-1289). */
    otto,
    /** The Todoist card: the person's own account for their Bots, and the sync with My tasks. */
    todoist,
    /** Todoist connected through Mexerica Plugins keeps working; its page opens from ours. */
    openTodoistPlugin:
      tabs.linesOf('todoist').length > 0
        ? () => setDetail({ slug: 'todoist', name: 'Todoist', key: false })
        : undefined,
    /** The computer accounts card: the team's provider accounts and their limits (MEP-1413). */
    boxAccounts,
    /** The Mintlify card: search of its public documentation, with no account (MEP-1955). */
    mintlify,
    searching,
    waitingToSearch,
    detail,
    busy: start.isPending,
    closeDetail: () => setDetail(null),
    accountsOf,
    logoOf,
    connect,
    open,
    activate,
    summary,
    withAccounts,
    /** Whether the team shares an account of a native card's service through Mexerica Plugins. */
    nativeShared: (key: string) => tabs.flags(serviceOf(key)).shared,
    googleRoute,
    hasRows: services.length > 0 || pending.length > 0 || adminCards.length > 0,
    pickPersonal,
    ...feed,
    /** The grid's categories, also the ones only official connectors fill. */
    categories: (visible: Parameters<typeof feed.categories>[0]) => {
      const listed = feed.categories(visible)

      return order.flatMap(({ id, title }) => {
        const found = listed.find((category) => category.id === id)

        if (found) return [found]

        return official.inCategory(id).length > 0 ||
          agendas.inCategory(id).length > 0 ||
          otto.inCategory(id).length > 0 ||
          todoist.inCategory(id).length > 0 ||
          boxAccounts.inCategory(id).length > 0 ||
          mintlify.inCategory(id)
          ? [{ id, title, items: [], personalItems: [] }]
          : []
      })
    },
    stream: source.stream,
    /** The first look: each category's first few cards, with "See all" for the rest. */
    firstLook: source.firstLook,
    /** The popular Mexerica Plugins services, for the row before the categories. */
    popular,
    /** The search box's extra props: catalog suggestions, and Google accounts routed here. */
    searchProps: (fallback: (provider: PersonalCredentialProvider) => void) => ({
      extra: [
        ...(origin === 'plugins' ? [] : ownSuggestions),
        ...(origin === 'native' ? [] : suggestions),
      ],
      searching,
      onPickPersonal: (provider: PersonalCredentialProvider) => {
        if (!pickPersonal(provider)) fallback(provider)
      },
    }),
  }
}

export type CatalogGridState = ReturnType<typeof useCatalogGrid>
