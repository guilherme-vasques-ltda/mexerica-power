import { useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { CatalogConnector } from '../../views/cloud/CatalogConnector'
import { useFocusBack } from '../connector-accounts/use-focus-back'
import { useOwnBots } from '../connector-accounts/use-own-bots'

import { catalogCardState } from './catalog-card'
import { CatalogConnectionList } from './CatalogConnections'
import { NewAccountBots } from './NewAccountBots'
import { useCatalogConnections } from './use-catalog'

import type { AddIntegrationKey } from '../../views/addIntegrationCatalog'
import type { BotAccessChoice } from '../../../shared/mexerica/bot-access'
import type { CardSource } from './card-source'
import type { CatalogCapabilities } from './contract'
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

/** One catalog service's accounts: each named, shared or removed, and another one added. */
export function CatalogServiceAccounts({
  teamId,
  caps,
  slug,
  name,
  keyed,
  onAdd,
  busy,
  addLabel,
  logoUrl,
}: {
  teamId: string
  caps: CatalogCapabilities
  slug: string
  name: string
  keyed: boolean
  addLabel?: string
  logoUrl?: string | null
  onAdd: (bots?: BotAccessChoice, onStarted?: () => void) => void
  busy: boolean
}) {
  const bots = useOwnBots(teamId)
  const [asking, setAsking] = useState(false)
  const button = useRef<HTMLButtonElement>(null)

  useFocusBack(asking, button)
  const rows = (useCatalogConnections(teamId, true) ?? []).filter(({ toolkit }) => toolkit === slug)

  return (
    <div className="space-y-2">
      {rows.length > 0 && (
        <CatalogConnectionList teamId={teamId} capabilities={caps} rows={rows} logoUrl={logoUrl} />
      )}
      {!caps.botAccess && (
        <p className="text-[12px] text-tertiary">
          {t('Each connection starts with no Bot allowed. Allow it per Bot in Bot details.')}
        </p>
      )}
      {asking ? (
        <NewAccountBots
          teamId={teamId}
          name={name}
          bots={bots}
          busy={busy}
          onConfirm={(choice) => onAdd(choice, () => setAsking(false))}
          onCancel={() => setAsking(false)}
        />
      ) : (
        <Button
          ref={button}
          type="button"
          size="sm"
          variant="secondary"
          disabled={busy}
          onClick={caps.botAccess ? () => setAsking(true) : () => onAdd()}
        >
          {rows.length > 0 ? t('Add another account') : (addLabel ?? t('Connect'))}
        </Button>
      )}
      {keyed && (
        <p className="text-[12px] text-secondary">
          {t(
            'Services that use your own key ask for it on the service page. Mexerica never sees it.',
          )}
        </p>
      )}
    </div>
  )
}
