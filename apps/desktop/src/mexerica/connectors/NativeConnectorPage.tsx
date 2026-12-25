import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { CatalogLogo } from '../../views/cloud/catalog-logo'
import { cardSource } from '../composio/card-source'
import { ConnectorAccountsPage } from '../connector-accounts/ConnectorAccountsPage'
import { LogoFrame } from '../connector-accounts/LogoFrame'

import type { CatalogItem } from '../../views/addIntegrationCatalog'
import type { IntegrationPlatformRow } from '../../views/cloud/team-home-bind'

type Sharing = Record<string, { owned: boolean; shared: boolean }> | undefined

function scopeOf(row: IntegrationPlatformRow, sharing: Sharing) {
  const access = sharing?.[row.key]

  if (!access) return t('Team connector')

  return access.shared ? t('Shared with the team') : t('Only me')
}

/**
 * The page of a connector with a card of its own: what it is, its Skill, and each connection with
 * who uses it. Managing one opens that connection's own page; connecting opens the service's form.
 */
export function NativeConnectorPage({
  item,
  rows,
  sharing,
  onAdd,
  onOpen,
}: {
  item: CatalogItem
  /** This connector's connections. */
  rows: readonly IntegrationPlatformRow[]
  sharing: Sharing
  onAdd: () => void
  onOpen: (rows: IntegrationPlatformRow[]) => void
}) {
  const logo = (size: number) => (
    <LogoFrame size={size}>{(inner) => <CatalogLogo provider={item.key} size={inner} />}</LogoFrame>
  )

  return (
    <ConnectorAccountsPage
      logo={logo(40)}
      smallLogo={logo(28)}
      name={item.name}
      description={item.description}
      source={cardSource(item.key, rows)}
      connector={item.key}
      accounts={rows.map((row) => ({
        key: row.key,
        name: row.account || item.name,
        detail: scopeOf(row, sharing),
        status: row.attention ? { text: row.attention, attention: true } : { text: t('Connected') },
        actions: (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            aria-label={t('Manage {name}', { name: row.account || item.name })}
            onClick={() => onOpen([row])}
          >
            {t('Manage')}
          </Button>
        ),
      }))}
      bots={[]}
      add={{ onClick: onAdd }}
      empty={t('No account connected yet.')}
    />
  )
}
