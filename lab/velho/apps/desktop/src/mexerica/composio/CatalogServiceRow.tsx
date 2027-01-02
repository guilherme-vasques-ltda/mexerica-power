import { CatalogConnector } from '../../views/cloud/CatalogConnector'

import { catalogCardState } from './catalog-card'

import type { AddIntegrationKey } from '../../views/addIntegrationCatalog'
import type { CardSource } from './card-source'
import type { ReactNode } from 'react'

/** A Mexerica Plugins service as a card of the Connectors grid. */
export function ServiceRow({
  slug,
  name,
  text,
  logo,
  source = 'plugins',
  onActivate,
  accounts,
}: {
  /** Native only where a service in its native spot holds a direct account. */
  source?: CardSource
  slug: string
  name: string
  text: string
  logo: ReactNode
  onActivate: () => void
  accounts: { label: string; attention: boolean }[]
}) {
  const state = catalogCardState(accounts)

  return (
    <CatalogConnector
      item={{ key: slug as AddIntegrationKey, name, description: text, haystack: '' }}
      installed={[]}
      connectedSummary={state.summary}
      logo={logo}
      source={source}
      onActivate={onActivate}
      onAdd={onActivate}
      onOpen={onActivate}
    />
  )
}
