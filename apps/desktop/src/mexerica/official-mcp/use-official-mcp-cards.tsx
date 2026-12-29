import { useState } from 'react'

import { officialMcpCategory } from '../../../shared/mexerica/official-mcp'

import { ownAccounts } from '../composio/browse-card'

import { officialMcpDescription, officialMcpSummary } from './copy'
import { OfficialMcpCard } from './OfficialMcpCards'
import {
  useDisconnectOfficialMcp,
  useOfficialMcpList,
  useOfficialMcpReturn,
  useStartOfficialMcp,
} from './use-official-mcp'

import type { OfficialMcpId, OfficialMcpProvider } from '../../../shared/mexerica/official-mcp'
import type { BrowseCard, WithAccounts } from '../composio/browse-card'
import type { OfficialMcpSignInTarget } from './window-api'

/**
 * The official connectors in the Connectors grid: each card in its category, the sign-in in the
 * system browser, the acceptance a broad-only provider needs first, and a card's detail.
 */
export function useOfficialMcpCards(
  teamId: string,
  matches: (words: string) => boolean,
  hidden: readonly OfficialMcpId[] = [],
  /** A search also finds what this server does not offer, to say so on its page. */
  searching = false,
) {
  const list = useOfficialMcpList(teamId)
  const providers = list.data ?? []
  const start = useStartOfficialMcp(teamId)
  const disconnect = useDisconnectOfficialMcp(teamId)
  const [detail, setDetail] = useState<OfficialMcpId | null>(null)
  const [consent, setConsent] = useState<{
    id: OfficialMcpId
    target?: OfficialMcpSignInTarget
    onStarted?: () => void
  } | null>(null)

  useOfficialMcpReturn(teamId)
  const shown = providers.filter(
    ({ id, name, available, connection, connections }) =>
      (available || searching || connection !== undefined || (connections?.length ?? 0) > 0) &&
      !hidden.includes(id) &&
      matches(
        `${name} ${id} ${officialMcpDescription(id)} ${connection?.name ?? ''} ${connections?.map((account) => account.name).join(' ') ?? ''}`,
      ),
  )
  /** Another account (`add`), or one of the person's again (`connection`); a broad-only one asks first. */
  const signIn = (
    provider: OfficialMcpProvider,
    target?: OfficialMcpSignInTarget,
    onStarted?: () => void,
  ) => {
    if (provider.broadOnly) setConsent({ id: provider.id, ...(target && { target }), onStarted })
    else start.mutate({ id: provider.id, ...(target && { target }) }, { onSuccess: onStarted })
  }

  return {
    teamId,
    read: list,
    providers,
    /** The list could not be read now: what is missing is unknown, never "not offered". */
    failed: list.isError,
    retry: () => void list.refetch(),
    busy: start.isPending || disconnect.isPending,
    connecting: start.isPending ? start.variables : undefined,
    /** The cards of one category, after the search. */
    inCategory: (category: string) =>
      shown.filter(({ id }) => officialMcpCategory(id) === category),
    /** A click always opens the connector's page, connected or not. */
    activate: (provider: OfficialMcpProvider) => setDetail(provider.id),
    signIn,
    accept: () => {
      if (!consent) return
      setConsent(null)
      const { onStarted, ...asked } = consent

      start.mutate({ ...asked, acceptBroad: true }, { onSuccess: onStarted })
    },
    /** Disconnects one account; the page stays open on the others. */
    disconnect: (provider: OfficialMcpProvider, account?: { connection: string; name: string }) =>
      disconnect.mutate({
        id: provider.id,
        name: account?.name ?? provider.name,
        ...(account && { connection: account.connection }),
      }),
    detail: providers.find(({ id }) => id === detail) ?? null,
    consent: providers.find(({ id }) => id === consent?.id) ?? null,
    closeDetail: () => setDetail(null),
    closeConsent: () => setConsent(null),
  }
}

export type OfficialMcpCardsState = ReturnType<typeof useOfficialMcpCards>

/** The cards of one category, with what the tabs and the sort read. */
export function officialMcpCards(
  state: OfficialMcpCardsState,
  category: string,
  withAccounts: WithAccounts = ownAccounts,
): BrowseCard[] {
  return state.inCategory(category).map((provider) => {
    const open = () => state.activate(provider)
    const { summary, shared, plugins } = withAccounts(
      provider.id,
      provider.name,
      officialMcpSummary(provider),
      open,
    )

    return {
      key: `official-${provider.id}`,
      name: provider.name,
      source: 'native',
      plugins,
      connected: summary !== null,
      shared,
      waiting: !provider.available && provider.connection === undefined,
      node: (
        <OfficialMcpCard
          key={`official-${provider.id}`}
          provider={provider}
          summary={summary}
          onActivate={open}
        />
      ),
    }
  })
}
