import { ConnectorAccountsPage } from '../connector-accounts/ConnectorAccountsPage'

import { catalogServiceText } from './catalog-text'
import { useServiceAccounts } from './use-service-accounts'

import type { ServiceAccounts } from './use-service-accounts'
import type { ReactNode } from 'react'

/** A Mexerica Plugins service's page in Connectors: what it does and the member's accounts in it. */
export function CatalogServicePage({
  notice,
  ...service
}: ServiceAccounts & { notice?: ReactNode }) {
  const { logo, unread, section, after } = useServiceAccounts(service)

  return (
    <ConnectorAccountsPage
      logo={logo(40)}
      name={service.name}
      source="plugins"
      description={catalogServiceText({ slug: service.slug, authState: 'composio_managed' })}
      notice={
        <>
          {unread}
          {notice}
        </>
      }
      {...section}
    >
      {after}
    </ConnectorAccountsPage>
  )
}
