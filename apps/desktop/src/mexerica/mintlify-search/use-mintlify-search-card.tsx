import { useState } from 'react'

import { t } from '../../i18n'
import { CatalogConnector } from '../../views/cloud/CatalogConnector'

import { MINTLIFY_SEARCH_ENDPOINT, mintlifySearchDescription } from './copy'
import { MintlifyLogo } from './MintlifyLogo'

import type { AddIntegrationKey } from '../../views/addIntegrationCatalog'
import type { IntegrationPlatformRow } from '../../views/cloud/team-home-bind'
import type { BrowseCard } from '../composio/browse-card'
import type { CatalogCapabilities } from '../composio/contract'

/** Where the Mintlify card sits in the Connectors grid. */
const CATEGORY = 'research'

/** The Mintlify card of the Connectors grid; hidden on a server that does not announce the search. */
export function useMintlifySearchCard(
  caps: CatalogCapabilities | null | undefined,
  rows: readonly Pick<IntegrationPlatformRow, 'provider' | 'principal' | 'headers'>[],
  matches: (words: string) => boolean,
) {
  const [open, setOpen] = useState(false)
  const servers = rows.filter(
    ({ provider, principal }) => provider === 'mcp' && principal === MINTLIFY_SEARCH_ENDPOINT,
  )
  const added = servers.some(({ headers }) => !headers?.length)
  const offered = caps?.mcpQueryProfiles?.includes('mintlify_search') === true
  const shown = offered && matches(`Mintlify Search ${mintlifySearchDescription()}`)

  return {
    added,
    /** Added with a header, which the server refuses for this address. */
    refused: !added && servers.length > 0,
    open: open && offered,
    setOpen,
    inCategory: (category: string) => shown && category === CATEGORY,
  }
}

export type MintlifySearchCardState = ReturnType<typeof useMintlifySearchCard>

export function mintlifySearchCards(card: MintlifySearchCardState, category: string): BrowseCard[] {
  if (!card.inCategory(category)) return []
  const show = () => card.setOpen(true)

  return [
    {
      key: 'mexerica-mintlify',
      name: 'Mintlify',
      connected: card.added,
      shared: card.added,
      node: (
        <CatalogConnector
          key="mexerica-mintlify"
          item={{
            key: 'mexerica-mintlify' as AddIntegrationKey,
            name: 'Mintlify',
            description: mintlifySearchDescription(),
            haystack: '',
          }}
          installed={[]}
          connectedSummary={card.added ? { text: t('Connected'), attention: false } : null}
          logo={<MintlifyLogo />}
          actionLabel={card.added ? t('Manage') : t('Open')}
          onActivate={show}
          onAdd={show}
          onOpen={show}
        />
      ),
    },
  ]
}
