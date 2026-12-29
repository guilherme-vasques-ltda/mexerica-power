import { t } from '../../i18n'
import { AccountsSection } from '../connector-accounts/ConnectorAccountsPage'

import { personalSlugOf } from './catalog-dedupe'
import { CatalogReturn } from './CatalogConnections'
import {
  connectable,
  unreadable,
  useCatalogCapabilities,
  useCatalogConnectionsQuery,
  useStartCatalogConnection,
} from './use-catalog'
import { useCatalogList } from './use-catalog-list'
import { useServiceAccounts } from './use-service-accounts'

import type { PersonalCredentialProvider } from '../../types'
import type { ServiceAccounts } from './use-service-accounts'

function Accounts(service: ServiceAccounts) {
  const { unread, section, after } = useServiceAccounts(service)

  return (
    <div className="space-y-3">
      {unread}
      <AccountsSection
        {...section}
        title={t('Mexerica Plugins')}
        add={section.add && { ...section.add, secondary: true }}
        empty={
          section.empty && t('Another way to connect. Its accounts and actions are kept apart.')
        }
      />
      {after}
    </div>
  )
}

/**
 * On the page of a service's other connector, its Mexerica Plugins accounts and the way to connect
 * one, so the service has a single card. Nothing shows while Mexerica Plugins has neither.
 */
export function PluginAccounts({
  teamId,
  slug,
  name,
  offer = true,
}: {
  teamId: string
  slug: string
  name: string
  /** False where Mexerica Plugins only keeps the accounts it already has. */
  offer?: boolean
}) {
  const caps = useCatalogCapabilities(teamId)
  const enabled = caps?.connections === true
  const found = useCatalogList(teamId, enabled).data?.find((service) => service.slug === slug)
  const service = found && connectable(found, caps) ? found : undefined
  const accounts = useCatalogConnectionsQuery(teamId, enabled)
  // Accounts that could not be read are said so there, never taken for none.
  const kept = unreadable(accounts) || accounts.data?.some(({ toolkit }) => toolkit === slug)
  const start = useStartCatalogConnection(teamId)
  const keyed = service?.authState === 'personal_key'

  if (!caps || !enabled || !(kept || (offer && service))) return null

  return (
    <Accounts
      teamId={teamId}
      caps={caps}
      slug={slug}
      name={name}
      logoUrl={found?.logoUrl}
      keyed={keyed}
      busy={start.isPending}
      addLabel={t('Connect with {name}', { name: t('Mexerica Plugins') })}
      {...(service && {
        onAdd: (bots, onStarted) =>
          start.mutate(
            { toolkit: slug, ...(keyed ? { key: true } : {}), ...(bots ? { bots } : {}) },
            { onSuccess: onStarted },
          ),
      })}
    />
  )
}

/** Below a personal account's direct connection, the ones its service has in Mexerica Plugins. */
export function PersonalPluginAccounts({
  teamId,
  provider,
  name,
}: {
  teamId: string
  provider: PersonalCredentialProvider
  name: string
}) {
  const slug = personalSlugOf(provider)

  if (!slug) return null

  return (
    <div className="mt-6">
      <PluginAccounts teamId={teamId} slug={slug} name={name} />
      <CatalogReturn teamId={teamId} />
    </div>
  )
}
