import { useState } from 'react'

import { officialMcpCategory } from '../../../shared/mexerica/official-mcp'
import { officialMcpDescription } from './copy'
import { OfficialMcpCard } from './OfficialMcpCards'
import {
  useDisconnectOfficialMcp,
  useOfficialMcp,
  useOfficialMcpReturn,
  useStartOfficialMcp,
} from './use-official-mcp'

import type { BrowseCard } from '../composio/browse-card'
import type { OfficialMcpId, OfficialMcpProvider } from '../../../shared/mexerica/official-mcp'

/**
 * The official connectors in the Connectors grid: each card in its category, the sign-in in the
 * system browser, the acceptance a broad-only provider needs first, and a card's detail.
 */
export function useOfficialMcpCards(
  teamId: string,
  matches: (words: string) => boolean,
  hidden: readonly OfficialMcpId[] = [],
) {
  const providers = useOfficialMcp(teamId) ?? []
  const start = useStartOfficialMcp(teamId)
  const disconnect = useDisconnectOfficialMcp(teamId)
  const [detail, setDetail] = useState<OfficialMcpId | null>(null)
  const [consent, setConsent] = useState<OfficialMcpId | null>(null)

  useOfficialMcpReturn(teamId)
  const shown = providers.filter(
    ({ id, name }) =>
      !hidden.includes(id) && matches(`${name} ${id} ${officialMcpDescription(id)}`),
  )
  const signIn = (provider: OfficialMcpProvider) => {
    if (provider.broadOnly) setConsent(provider.id)
    else start.mutate({ id: provider.id })
  }

  return {
    teamId,
    providers,
    busy: start.isPending || disconnect.isPending,
    /** The cards of one category, after the search. */
    inCategory: (category: string) =>
      shown.filter(({ id }) => officialMcpCategory(id) === category),
    /** A click: a provider with no connection signs in; anything else opens its detail. */
    activate: (provider: OfficialMcpProvider) => {
      if (provider.available && !provider.connection) signIn(provider)
      else setDetail(provider.id)
    },
    signIn,
    accept: (id: OfficialMcpId) => {
      setConsent(null)
      start.mutate({ id, acceptBroad: true })
    },
    disconnect: (provider: OfficialMcpProvider) => {
      setDetail(null)
      disconnect.mutate({ id: provider.id, name: provider.name })
    },
    detail: providers.find(({ id }) => id === detail) ?? null,
    consent: providers.find(({ id }) => id === consent) ?? null,
    closeDetail: () => setDetail(null),
    closeConsent: () => setConsent(null),
  }
}

export type OfficialMcpCardsState = ReturnType<typeof useOfficialMcpCards>

/** The cards of one category, with what the tabs and the sort read. */
export function officialMcpCards(state: OfficialMcpCardsState, category: string): BrowseCard[] {
  return state.inCategory(category).map((provider) => ({
    key: `official-${provider.id}`,
    name: provider.name,
    connected: provider.connection !== undefined,
    shared: false,
    node: (
      <OfficialMcpCard
        key={`official-${provider.id}`}
        provider={provider}
        onActivate={() => state.activate(provider)}
      />
    ),
  }))
}
