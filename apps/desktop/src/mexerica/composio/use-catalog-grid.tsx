import { useCatalogData } from './use-catalog-data'
import type { Service } from './use-catalog-data'
import { useState } from 'react'

import { t } from '../../i18n'
import { usePersonalCredentials } from '../../views/cloud/use-personal-credentials'
import { credentialsFor } from '../../views/settings/personalAccounts'
import { nameOf } from '../../views/settings/personalCredentials'
import { TodoistMark } from '../todoist/TodoistLogo'
import { catalogCardState } from './catalog-card'
import { googleSlugOf, nativeKeyOf, nativeSlugs } from './catalog-dedupe'
import { ConnectionLogo } from './ConnectionLogo'
import { withoutMovedCopies } from './moved-copies'
import { useStartCatalogConnection } from './use-catalog'
import { ownAccounts } from './browse-card'
import type { BotAccessChoice } from '../../../shared/mexerica/bot-access'
import type { WithAccounts } from './browse-card'
import type { CatalogAuthState } from './contract'
import type { PersonalCredentialProvider } from '../../types'
import type { CatalogItem } from '../../views/addIntegrationCatalog'
import type { ExtraSuggestion } from '../../views/cloud/connector-search'
type Detail = { slug: string; name: string; key: boolean; native?: () => void }

export type { CategoryPick } from './catalog-pick'
export { useGoogleService } from './use-catalog-source'

const SUGGESTION_LIMIT = 5

export function useCatalogGrid(args: Parameters<typeof useCatalogData>[0]) {
  const { teamId } = args
  const {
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
    state,
  } = useCatalogData(args)
  const {
    enabled,
    origin,
    otto,
    boxAccounts,
    official,
    agendas,
    todoist,
    mintlify,
    searching,
    services,
    pending,
    adminCards,
  } = state
  const start = useStartCatalogConnection(teamId)
  const { credentials, googleClient } = usePersonalCredentials(teamId)
  const [detail, setDetail] = useState<Detail | null>(null)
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
    ...state,
    closeNative: () => setNative(null),
    googleClient,
    /** Part of the catalog could not be read now; what is missing is unknown, not unavailable. */
    unchecked: capabilities.isError || official.failed || source.failed,
    recheck: () => {
      if (capabilities.isError) void capabilities.refetch()
      if (official.failed) official.retry()
      source.retry()
    },
    ...tabs,
    /** Todoist connected through Mexerica Plugins keeps working; its page opens from ours. */
    openTodoistPlugin:
      tabs.linesOf('todoist').length > 0
        ? () => setDetail({ slug: 'todoist', name: 'Todoist', key: false })
        : undefined,
    detail,
    busy: start.isPending,
    closeDetail: () => setDetail(null),
    accountsOf,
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
