import { useState } from 'react'

import { useDebouncedValue } from '../../components/agent/panel/historyPageHooks'
import { useTeamRole } from '../../hooks/useTeamRole'
import { t } from '../../i18n'
import { searchTerms } from '../../views/cloud/connector-suggestions'
import { usePersonalCredentials } from '../../views/cloud/use-personal-credentials'
import { credentialsFor } from '../../views/settings/personalAccounts'
import { nameOf } from '../../views/settings/personalCredentials'
import { hiddenNatives, useNativeNotReady } from '../native-readiness'

import { catalogCardState, accountsLines } from './catalog-card'
import { categoryOf, categoryOrder } from './catalog-categories'
import { googleSlugOf, nativeKeyOf } from './catalog-dedupe'
import { catalogServiceText, queryCardDetail } from './catalog-text'
import { ConnectionLogo } from './ConnectionLogo'
import { catalogStartRoute, isQueryCatalogCard, queryCatalogCards } from './contract'
import { withoutMovedCopies } from './moved-copies'
import { SHOW_SETUP_SERVICES } from './setup-services'
import {
  useCatalogCapabilities,
  useCatalogConnections,
  useCatalogServicePages,
  useCatalogServices,
  useStartCatalogConnection,
} from './use-catalog'

import type { PluginCategoryId } from './catalog-categories'
import type { QueryCardId } from './catalog-text'
import type { CatalogAuthState, CatalogCapabilities, CatalogService } from './contract'
import type { PersonalCredentialProvider } from '../../types'
import type {
  AddIntegrationKey,
  CatalogCategory,
  CatalogItem,
} from '../../views/addIntegrationCatalog'
import type { ExtraSuggestion } from '../../views/cloud/connector-search'
import type { IntegrationPlatformRow } from '../../views/cloud/team-home-bind'
import type { PersonalConnector } from '../../views/settings/personalCredentials'

type Service = Pick<CatalogService, 'slug' | 'name' | 'authState'> & {
  logoUrl?: string | null
  text: string
  category: PluginCategoryId | null
}
type Visible = CatalogCategory & { personalItems: PersonalConnector[] }
type Detail = { slug: string; name: string; key: boolean; native?: () => void }

const MCP_CARDS: ReadonlySet<QueryCardId> = new Set(['context7', 'firecrawl'])
const SUGGESTION_LIMIT = 5

const connectable = (service: CatalogService, caps: CatalogCapabilities | undefined) =>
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
 * The Mexerica Plugins catalog inside the Connectors grid: each service the grid has no card for,
 * filed in its category and filtered by the same search. A server that does not announce the
 * catalog gets nothing here.
 */
export function useCatalogGrid({
  teamId,
  filter,
  catalog,
  rows,
  onAdd,
  onOpen,
  showSetup = SHOW_SETUP_SERVICES,
}: {
  teamId: string
  filter: string
  catalog: readonly CatalogCategory[]
  /** The native connections, and how a native card adds or opens them. */
  rows: readonly IntegrationPlatformRow[]
  onAdd: (key: AddIntegrationKey) => void
  onOpen: (rows: IntegrationPlatformRow[]) => void
  /** Lists what still needs setup on the server; off by default. */
  showSetup?: boolean
}) {
  const caps = useCatalogCapabilities(teamId)
  const enabled = caps?.connections === true
  const isAdmin = useTeamRole(teamId) === 'ADMINISTRATOR'
  const terms = searchTerms(filter)
  const query = filter.trim()
  const debouncedQuery = useDebouncedValue(query, 120)
  const waitingToSearch = query !== '' && query !== debouncedQuery
  const pages = useCatalogServicePages(
    teamId,
    query === '' ? '' : debouncedQuery,
    enabled && !waitingToSearch,
  )
  const searching = enabled && (waitingToSearch || (pages.isPending && pages.isFetching))
  const connections = useCatalogConnections(teamId, enabled) ?? []
  const start = useStartCatalogConnection(teamId)
  const { credentials } = usePersonalCredentials(teamId)
  const google = {
    gmail: useGoogleService(teamId, 'gmail', enabled, caps),
    googlecalendar: useGoogleService(teamId, 'googlecalendar', enabled, caps),
    googledrive: useGoogleService(teamId, 'googledrive', enabled, caps),
  } as Record<string, CatalogService | null>
  const [detail, setDetail] = useState<Detail | null>(null)

  const notReady = hiddenNatives(useNativeNotReady(), new Set(rows.map((row) => row.provider)))
  const nativeKeys = new Set(catalog.flatMap(({ items }) => items.map(({ key }) => key as string)))
  const all = waitingToSearch ? [] : (pages.data?.pages.flatMap((page) => page.items) ?? [])
  const logoOf = (slug: string) => all.find((service) => service.slug === slug)?.logoUrl
  const loaded = all.filter(({ slug }) => !isQueryCatalogCard(slug) && !nativeKeyOf(slug, notReady))
  const matches = (words: string) => terms.every((term) => words.toLowerCase().includes(term))
  const cards = caps ? queryCatalogCards.filter(({ id, name }) => matches(`${name} ${id}`)) : []
  const startable = queryCatalogCards.filter(
    ({ id }) => enabled && !MCP_CARDS.has(id) && catalogStartRoute(id, caps),
  )
  const readable = cards.filter((card) => startable.includes(card) && !nativeKeys.has(card.id))
  const listed = new Set(loaded.map(({ slug }) => slug))
  const connectedOnly = [...new Map(connections.map((row) => [row.toolkit, row])).values()].filter(
    ({ toolkit, serviceName }) =>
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
  const admin = enabled && isAdmin && showSetup
  const pending = admin ? loaded.filter((service) => !connectable(service, caps)) : []
  const adminCards = admin
    ? cards.filter((card) => !startable.includes(card)).map(({ id }) => id)
    : []
  const order = categoryOrder(catalog)
  const placed = new Set<PluginCategoryId | null>(order.map(({ id }) => id))
  const byName = (a: Service, b: Service) => a.name.localeCompare(b.name)
  const inCategory = (id: PluginCategoryId) =>
    services.filter(({ category }) => category === id).sort(byName)
  const rest = services.filter(({ category }) => !placed.has(category))

  const accountsOf = (slug: string) => connections.filter(({ toolkit }) => toolkit === slug)
  const connect = (slug: string, authState: CatalogAuthState) =>
    start.mutate({ toolkit: slug, ...(authState === 'personal_key' ? { key: true as const } : {}) })
  const open = (service: Pick<Service, 'slug' | 'name' | 'authState'>) =>
    accountsOf(service.slug).length > 0
      ? setDetail({
          slug: service.slug,
          name: service.name,
          key: service.authState === 'personal_key',
        })
      : connect(service.slug, service.authState)
  const readOnly = (key: string) =>
    startable.find(({ id }) => id === key) ?? (accountsOf(key).length > 0 ? { id: key } : null)

  /**
   * A native card's click: when Mexerica Plugins also reaches the service, its detail offers both
   * ways in; otherwise the card does what it always did.
   */
  const activate = (
    item: CatalogItem,
    personal: PersonalCredentialProvider | null,
    openPersonal: (provider: PersonalCredentialProvider) => void,
  ) => {
    const own = personal ? () => openPersonal(personal) : undefined
    const installed = rows.filter((row) => row.provider === item.key)
    const native = own ?? (() => (installed.length > 0 ? onOpen(installed) : onAdd(item.key)))

    return readOnly(item.key)
      ? () => setDetail({ slug: item.key, name: item.name, key: false, native })
      : own
  }

  /** A native card's state, counting the accounts connected through Mexerica Plugins too. */
  const summary = (key: string, base: { text: string; attention: boolean } | null) =>
    base ?? (enabled ? catalogCardState(accountsLines(accountsOf(key))).summary : null)
  /** A Google service connects through Mexerica Plugins unless only the direct path can. */
  const googleRoute = (provider: PersonalCredentialProvider) => {
    const slug = googleSlugOf(provider)

    if (!enabled || !slug) return null
    const service = google[slug]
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
    if (route.plugin.length > 0) setDetail({ slug: route.slug, name: nameOf(provider), key: false })
    else if (route.service) connect(route.slug, route.service.authState)

    return true
  }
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
    rest,
    inCategory,
    pending,
    adminCards,
    pages,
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
    googleRoute,
    hasRows: services.length > 0 || pending.length > 0 || adminCards.length > 0,
    pickPersonal,
    /** The grid's categories, with ours and the native ones only Mexerica Plugins fills. */
    categories: (visible: readonly Visible[]) =>
      order.flatMap(({ id, title }): (Omit<Visible, 'id'> & { id: PluginCategoryId })[] => {
        const shown = visible.find((category) => category.id === id)

        if (shown) return [{ ...shown, id }]

        return inCategory(id).length > 0 ? [{ id, title, items: [], personalItems: [] }] : []
      }),
    /** The search box's extra props: catalog suggestions, and Google accounts routed here. */
    searchProps: (fallback: (provider: PersonalCredentialProvider) => void) => ({
      extra: suggestions,
      searching,
      onPickPersonal: (provider: PersonalCredentialProvider) => {
        if (!pickPersonal(provider)) fallback(provider)
      },
    }),
  }
}

export type CatalogGridState = ReturnType<typeof useCatalogGrid>
