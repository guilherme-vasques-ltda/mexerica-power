import { useState } from 'react'

import { t } from '../../i18n'
import { CatalogConnector } from '../../views/cloud/CatalogConnector'
import { OfficialMcpLogo } from '../official-mcp/logos/OfficialMcpLogo'

import { ottoDescription } from './copy'
import { useOtto } from './use-otto'

import type { AddIntegrationKey } from '../../views/addIntegrationCatalog'
import type { BrowseCard } from '../composio/browse-card'

/** Where the Otto card sits in the Connectors grid. */
const CATEGORY = 'social'

/** The Otto card of the Connectors grid; hidden on a server without Otto. */
export function useOttoCard(teamId: string, matches: (words: string) => boolean) {
  const state = useOtto(teamId).data ?? null
  const [open, setOpen] = useState(false)
  const offered = state !== null && (state.available || state.accounts.length > 0)
  const shown = offered && matches(`Otto Doti X LinkedIn Threads ${ottoDescription()}`)

  return {
    teamId,
    state,
    /** Whether this server offers Otto natively, so the sign-in card of the same name hides. */
    offered,
    open: open && state !== null,
    setOpen,
    inCategory: (category: string) => (shown && category === CATEGORY ? [state] : []),
  }
}

export type OttoCardState = ReturnType<typeof useOttoCard>

export function ottoCards(card: OttoCardState, category: string): BrowseCard[] {
  return card.inCategory(category).map((state) => {
    const count = state.accounts.length
    const attention = state.accounts.some(({ status }) => status === 'reconnect')
    const connected =
      count === 0
        ? null
        : attention
          ? { text: t('Reconnect needed'), attention: true }
          : { text: t('Connected · accounts: {n}', { n: count }), attention: false }

    return {
      key: 'mexerica-otto',
      name: 'Otto',
      connected: connected !== null,
      shared: false,
      node: (
        <CatalogConnector
          key="mexerica-otto"
          item={{
            key: 'mexerica-otto' as AddIntegrationKey,
            name: 'Otto',
            description: ottoDescription(),
            haystack: '',
          }}
          installed={[]}
          connectedSummary={connected}
          logo={<OfficialMcpLogo id="otto" size={20} />}
          actionLabel={connected ? t('Manage') : t('Open')}
          onActivate={() => card.setOpen(true)}
          onAdd={() => card.setOpen(true)}
          onOpen={() => card.setOpen(true)}
        />
      ),
    }
  })
}
