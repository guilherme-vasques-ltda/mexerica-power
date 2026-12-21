import { Cloud } from 'lucide-react'
import { useState } from 'react'

import { t } from '../../i18n'
import { CatalogConnector } from '../../views/cloud/CatalogConnector'

import { boxAccountsDescription, boxAccountsName } from './copy'
import { useBoxAccounts } from './use-box-accounts'

import type { AddIntegrationKey } from '../../views/addIntegrationCatalog'
import type { BrowseCard } from '../composio/browse-card'

/** Where the computer accounts card sits in the Connectors grid. */
const CATEGORY = 'infrastructure'

/**
 * The computer accounts card of the Integrations grid. Hidden on a server from before the accounts,
 * and on one with no provider that takes them and no account left to remove.
 */
export function useBoxAccountsCard(teamId: string, matches: (words: string) => boolean) {
  const state = useBoxAccounts(teamId).data ?? null
  const [open, setOpen] = useState(false)
  const offered = state !== null && (state.providers.length > 0 || state.accounts.length > 0)
  const shown = offered && matches(`${boxAccountsName()} cloud box ${boxAccountsDescription()}`)

  return {
    teamId,
    state,
    open: open && state !== null,
    setOpen,
    inCategory: (category: string) => (shown && category === CATEGORY ? [state] : []),
  }
}

export type BoxAccountsCardState = ReturnType<typeof useBoxAccountsCard>

export function boxAccountsCards(card: BoxAccountsCardState, category: string): BrowseCard[] {
  return card.inCategory(category).map((state) => {
    const count = state.accounts.length
    const connected =
      count === 0
        ? null
        : state.accounts.some((account) => account.keyRejected)
          ? { text: t('Reconnect needed'), attention: true }
          : { text: t('Connected · accounts: {n}', { n: count }), attention: false }

    return {
      key: 'mexerica-box-accounts',
      name: boxAccountsName(),
      connected: connected !== null,
      shared: count > 0,
      node: (
        <CatalogConnector
          key="mexerica-box-accounts"
          item={{
            key: 'mexerica-box-accounts' as AddIntegrationKey,
            name: boxAccountsName(),
            description: boxAccountsDescription(),
            haystack: '',
          }}
          installed={[]}
          connectedSummary={connected}
          logo={<Cloud aria-hidden className="h-5 w-5 text-secondary" strokeWidth={1.75} />}
          actionLabel={connected ? t('Manage') : t('Open')}
          onActivate={() => card.setOpen(true)}
          onAdd={() => card.setOpen(true)}
          onOpen={() => card.setOpen(true)}
        />
      ),
    }
  })
}
