import { useState } from 'react'

import { useTeamRole } from '../../hooks/useTeamRole'
import { t } from '../../i18n'
import { searchTerms } from '../../views/cloud/connector-suggestions'
import { usePersonalCredentials } from '../../views/cloud/use-personal-credentials'
import { credentialsFor } from '../../views/settings/personalAccounts'
import { nameOf } from '../../views/settings/personalCredentials'

import { googleSlugOf, nativeKeyOf } from './catalog-dedupe'
import { catalogServiceText, queryCardDetail } from './catalog-text'
import { ServiceLogo } from './CatalogPicker'
import { catalogStartRoute, isQueryCatalogCard, queryCatalogCards } from './contract'
import {
  useCatalogCapabilities,
  useCatalogConnections,
  useCatalogServicePages,
  useCatalogServices,
  useStartCatalogConnection,
} from './use-catalog'

import type { PersonalCredentialProvider } from '../../types'
import type { ExtraSuggestion } from '../../views/cloud/connector-search'
import type { QueryCardId } from './catalog-text'
import type { CatalogAuthState, CatalogCapabilities, CatalogService } from './contract'

type Service = Pick<CatalogService, 'slug' | 'name' | 'logoUrl' | 'authState'> & { text: string }

const MCP_CARDS: readonly QueryCardId[] = ['context7', 'firecrawl']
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
 * The Mexerica Plugins catalog inside the Connectors grid: the services the grid has no card for,
 * filtered by the same search. A server that does not announce the catalog gets nothing here.
 */
export function useCatalogGrid(teamId: string, filter: string) {
  const caps = useCatalogCapabilities(teamId)
  const enabled = caps?.connections === true
  const isAdmin = useTeamRole(teamId) === 'ADMINISTRATOR'
  const terms = searchTerms(filter)
  const pages = useCatalogServicePages(teamId, filter.trim(), enabled)
  const connections = useCatalogConnections(teamId, enabled) ?? []
  const start = useStartCatalogConnection(teamId)
  const { credentials } = usePersonalCredentials(teamId)
  const google = {
    gmail: useGoogleService(teamId, 'gmail', enabled, caps),
    googlecalendar: useGoogleService(teamId, 'googlecalendar', enabled, caps),
    googledrive: useGoogleService(teamId, 'googledrive', enabled, caps),
  } as Record<string, CatalogService | null>
  const [detail, setDetail] = useState<{ slug: string; name: string; key: boolean } | null>(null)

  const loaded = (pages.data?.pages.flatMap((page) => page.items) ?? []).filter(
    ({ slug }) => !isQueryCatalogCard(slug) && !nativeKeyOf(slug),
  )
  const matches = (words: string) => terms.every((term) => words.toLowerCase().includes(term))
  const cards = caps ? queryCatalogCards.filter(({ id, name }) => matches(`${name} ${id}`)) : []
  const readable = cards.filter(
    ({ id }) => enabled && !MCP_CARDS.includes(id) && catalogStartRoute(id, caps),
  )
  const listed = new Set(loaded.map(({ slug }) => slug))
  const connectedOnly = [...new Map(connections.map((row) => [row.toolkit, row])).values()].filter(
    ({ toolkit, serviceName }) =>
      !listed.has(toolkit) &&
      !isQueryCatalogCard(toolkit) &&
      !nativeKeyOf(toolkit) &&
      matches(`${serviceName} ${toolkit}`),
  )
  const services: Service[] = enabled
    ? [
        ...readable.map(({ id, name }) => ({
          slug: id,
          name,
          logoUrl: null,
          authState: 'composio_managed' as const,
          text: queryCardDetail(id),
        })),
        ...connectedOnly.map(({ toolkit, serviceName, key }) => ({
          slug: toolkit,
          name: serviceName,
          logoUrl: null,
          authState: key ? ('personal_key' as const) : ('composio_managed' as const),
          text: t('Connects with sign-in'),
        })),
        ...loaded
          .filter((service) => connectable(service, caps))
          .map((service) => ({ ...service, text: catalogServiceText(service) })),
      ]
    : []
  const pending = enabled && isAdmin ? loaded.filter((service) => !connectable(service, caps)) : []
  const adminCards = isAdmin
    ? cards.filter((card) => !readable.includes(card)).map(({ id }) => id)
    : []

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

  /** A Google service connects through Mexerica Plugins unless only the direct path can. */
  const googleRoute = (provider: PersonalCredentialProvider) => {
    const slug = googleSlugOf(provider)

    if (!enabled || !slug) return null
    const service = google[slug]
    const plugin = accountsOf(slug)

    if (!service && plugin.length === 0) return null

    return { slug, service, plugin, direct: credentialsFor(credentials, provider, teamId) }
  }

  /** A search result for a Google account handled here; false leaves it to the direct path. */
  const pickPersonal = (provider: PersonalCredentialProvider) => {
    const route = googleRoute(provider)

    if (!route || route.direct.length > 0) return false
    if (route.plugin.length > 0) setDetail({ slug: route.slug, name: nameOf(provider), key: false })
    else if (route.service) connect(route.slug, route.service.authState)

    return true
  }
  const suggestions = (terms.length > 0 ? services.slice(0, SUGGESTION_LIMIT) : []).map(
    (service): ExtraSuggestion => ({
      key: `plugins-${service.slug}`,
      name: service.name,
      logo: <ServiceLogo service={service} size={16} />,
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
    pending,
    adminCards,
    pages,
    detail,
    busy: start.isPending,
    closeDetail: () => setDetail(null),
    accountsOf,
    connect,
    open,
    googleRoute,
    hasRows: services.length > 0 || pending.length > 0 || adminCards.length > 0,
    pickPersonal,
    /** The search box's extra props: catalog suggestions, and Google accounts routed here. */
    searchProps: (fallback: (provider: PersonalCredentialProvider) => void) => ({
      extra: suggestions,
      onPickPersonal: (provider: PersonalCredentialProvider) => {
        if (!pickPersonal(provider)) fallback(provider)
      },
    }),
  }
}

export type CatalogGridState = ReturnType<typeof useCatalogGrid>
