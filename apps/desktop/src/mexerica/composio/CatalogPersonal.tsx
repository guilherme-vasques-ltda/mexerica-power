import { CloudLogo } from '../../components/CloudLogo'
import { t } from '../../i18n'
import { PersonalConnectors } from '../../views/cloud/personal-connectors'
import { usePersonalCredentials } from '../../views/cloud/use-personal-credentials'
import { nameOf } from '../../views/settings/personalCredentials'

import { googleSource } from './card-source'
import { CATALOG_GRID, accountsLines } from './catalog-card'
import { googleSlugOf } from './catalog-dedupe'
import { CatalogReturn } from './CatalogConnections'
import { CatalogServiceAccounts, ServiceRow } from './CatalogServiceRow'
import { useCatalogCapabilities, useStartCatalogConnection } from './use-catalog'
import { useGoogleService } from './use-catalog-grid'

import type { PersonalCredentialProvider } from '../../types'
import type { PersonalConnector } from '../../views/settings/personalCredentials'
import type { CatalogGridState } from './use-catalog-grid'

/**
 * The member's own accounts as cards of the category's grid, after the others in it, so the grid
 * leaves no empty cell between them. Gmail, Google Drive and Google Calendar in their native spot. With the catalog announced, one
 * line counts the direct accounts and the Mexerica Plugins ones, and a new account connects
 * through Mexerica Plugins; otherwise the native row stays as it was.
 */
export function CatalogPersonal({
  grid,
  items,
  ...props
}: Parameters<typeof PersonalConnectors>[0] & { grid: CatalogGridState }) {
  const routed = items.flatMap((item) => {
    const route = grid.googleRoute(item.provider)

    return route ? [{ item, route }] : []
  })
  const direct = items.filter((item) => !routed.some((row) => row.item === item))

  return (
    <div className="contents [&>div]:contents [&>section>div]:contents [&>section]:contents">
      {direct.length > 0 && <PersonalConnectors {...props} items={direct} />}
      {routed.length > 0 && (
        <div className={CATALOG_GRID}>
          {routed.map(({ item, route }) => (
            <GoogleRow
              key={item.provider}
              grid={grid}
              item={item}
              route={route}
              onOpenAccount={props.onOpenAccount}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function GoogleRow({
  grid,
  item,
  route,
  onOpenAccount,
}: {
  grid: CatalogGridState
  item: PersonalConnector
  route: NonNullable<ReturnType<CatalogGridState['googleRoute']>>
  onOpenAccount: (provider: PersonalConnector['provider']) => void
}) {
  const name = nameOf(item.provider)
  const { googleClient } = usePersonalCredentials(grid.teamId)

  return (
    <ServiceRow
      slug={route.slug}
      name={name}
      text={item.summary}
      logo={<CloudLogo provider={item.provider} size={20} />}
      source={route.direct.length > 0 ? googleSource(googleClient) : 'plugins'}
      accounts={[
        ...route.direct.map(({ login, available }) => ({
          label: login,
          attention: available === false,
        })),
        ...accountsLines(route.plugin),
      ]}
      onActivate={() => {
        if (route.direct.length > 0) onOpenAccount(item.provider)
        else grid.pickPersonal(item.provider)
      }}
    />
  )
}

/**
 * Below a Google service's direct accounts: the ones connected through Mexerica Plugins and the
 * way to add another, since a direct Google grant is one per team.
 */
export function GoogleCatalogAccounts({
  teamId,
  provider,
}: {
  teamId: string
  provider: PersonalCredentialProvider | 'googlesheets'
}) {
  const caps = useCatalogCapabilities(teamId)
  const enabled = caps?.connections === true
  const slug = provider === 'googlesheets' ? provider : (googleSlugOf(provider) ?? '')
  const service = useGoogleService(teamId, slug, enabled && slug !== '', caps)
  const keyed = provider === 'googlesheets' && service?.authState === 'personal_key'
  const start = useStartCatalogConnection(teamId)

  if (!caps || !enabled || !service) return null

  return (
    <div className="mt-3">
      <p className="mb-1 text-[12px] font-medium text-secondary">{t('Mexerica Plugins')}</p>
      <CatalogServiceAccounts
        teamId={teamId}
        caps={caps}
        slug={slug}
        name={provider === 'googlesheets' ? 'Google Sheets' : nameOf(provider)}
        keyed={keyed}
        busy={start.isPending}
        onAdd={(bots, onStarted) =>
          start.mutate(
            { toolkit: slug, ...(keyed ? { key: true } : {}), ...(bots ? { bots } : {}) },
            { onSuccess: onStarted },
          )
        }
      />
      {provider !== 'googlesheets' && <CatalogReturn teamId={teamId} />}
    </div>
  )
}
