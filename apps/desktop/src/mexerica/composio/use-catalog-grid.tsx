import { useCatalogData } from './use-catalog-data'
import type { Service } from './use-catalog-data'
import { useState } from 'react'

import { t } from '../../i18n'
import { usePersonalCredentials } from '../../views/cloud/use-personal-credentials'
import { credentialsFor } from '../../views/settings/personalAccounts'
import { nameOf } from '../../views/settings/personalCredentials'
import { TodoistMark } from '../todoist/TodoistLogo'
import { catalogCardState } from './catalog-card'
import { nativeKeyOf, nativeSlugs, personalSlugOf } from './catalog-dedupe'
import { ConnectionLogo } from './ConnectionLogo'
import { withoutMovedCopies } from './moved-copies'
import { useStartCatalogConnection } from './use-catalog'
import { ownAccounts } from './browse-card'
import type { BotAccessChoice } from '../../../shared/mexerica/bot-access'
import type { WithAccounts } from './browse-card'
import type { CatalogAuthState } from './contract'
import type { PersonalCredentialProvider } from '../../types'
import { isGoogle } from '../../types/personal-credentials'
import type { CatalogCategory, CatalogItem } from '../../views/addIntegrationCatalog'
import type { PersonalConnector } from '../../views/settings/personalCredentials'
import type { ExtraSuggestion } from '../../views/cloud/connector-search'
type Detail = {
  slug: string
  name: string
  key: boolean
  /** The service's other way in, and what its button says. */
  native?: () => void
  nativeLabel?: string
}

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
    list,
    accountReads,
    offered,
    startable,
    tabs,
    state,
  } = useCatalogData(args)
  const { enabled, otto, boxAccounts, official, agendas, todoist, mintlify, searching, services } =
    state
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
          plugins: offered(slug) !== null || accountsOf(slug).length > 0,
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
  /** A Google or Microsoft service in the catalog: its accounts there and the direct ones. */
  const personalRoute = (provider: PersonalCredentialProvider) => {
    const slug = personalSlugOf(provider)

    if (!enabled || !slug) return null
    const service = offered(slug)
    const plugin = accountsOf(slug)

    if (!service && plugin.length === 0) return null

    return {
      slug,
      service,
      plugin,
      direct: withoutMovedCopies(credentialsFor(credentials, provider, teamId), plugin),
    }
  }

  /**
   * Opens a personal account's page: the direct one, which also lists the Mexerica Plugins
   * accounts, or the service's own while it has no direct account.
   */
  const pickPersonal = (
    provider: PersonalCredentialProvider,
    openDirect: (provider: PersonalCredentialProvider) => void,
  ) => {
    const route = personalRoute(provider)

    if (!route || credentials === null || route.direct.length > 0) openDirect(provider)
    else
      setDetail({
        slug: route.slug,
        name: nameOf(provider),
        key: false,
        ...(!isGoogle(provider) && {
          native: () => openDirect(provider),
          nativeLabel: t('Connect as a personal account'),
        }),
      })
  }
  // Before the accounts are read, a suggestion does not say its service is not connected.
  const unconnected = state.accountsKnown ? t('Connect') : null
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
                : unconnected,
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
      status: accountsOf(service.slug).length > 0 ? t('Connected') : unconnected,
      pick: () => open(service),
    }),
  )

  return {
    teamId,
    ...state,
    closeNative: () => setNative(null),
    googleClient,
    /** Part of the catalog could not be read now; what is missing is unknown, not unavailable. */
    unchecked: capabilities.isError || official.failed || (list.isError && !list.data),
    recheck: () => {
      if (capabilities.isError) void capabilities.refetch()
      if (official.failed) official.retry()
      for (const read of [list, ...accountReads])
        if (read.isError) void read.refetch({ cancelRefetch: false })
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
    personalRoute,
    pickPersonal,
    /** The grid's categories, in order: every one with a card of any origin, and the picked one. */
    categories: (native: readonly (CatalogCategory & { personalItems: PersonalConnector[] })[]) =>
      order.flatMap(({ id, title }) => {
        const listed = native.find((category) => category.id === id)

        if (listed) return [{ ...listed, id }]
        const kept =
          id === tabs.picked ||
          tabs.servicesIn(id, 'all').length > 0 ||
          mintlify.inCategory(id) ||
          [official, agendas, otto, todoist, state.inbox, boxAccounts].some(
            (card) => card.inCategory(id).length > 0,
          )

        return kept ? [{ id, title, items: [], personalItems: [] }] : []
      }),
    /** The search box's extra props: catalog suggestions, and Google accounts routed here. */
    searchProps: (fallback: (provider: PersonalCredentialProvider) => void) => ({
      extra: [
        ...(tabs.origin === 'plugins' ? [] : ownSuggestions),
        ...(tabs.origin === 'native' ? [] : suggestions),
      ],
      searching,
      onPickPersonal: (provider: PersonalCredentialProvider) => pickPersonal(provider, fallback),
    }),
  }
}

export type CatalogGridState = ReturnType<typeof useCatalogGrid>
