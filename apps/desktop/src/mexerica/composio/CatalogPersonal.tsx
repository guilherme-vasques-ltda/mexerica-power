import { CloudLogo } from '../../components/CloudLogo'
import { PersonalConnectors } from '../../views/cloud/personal-connectors'
import { nameOf } from '../../views/settings/personalCredentials'

import { personalSource } from './card-source'
import { CATALOG_GRID } from './catalog-card'
import { ServiceRow } from './CatalogServiceRow'

import type { PersonalConnector } from '../../views/settings/personalCredentials'
import type { CatalogGridState } from './use-catalog-grid'

/**
 * The member's own accounts as cards of the category's grid, after the others in it, so the grid
 * leaves no empty cell between them. A Google or Microsoft service keeps one card in its native
 * spot: with the catalog announced, one line counts the direct accounts and the Mexerica Plugins
 * ones, and the service's page has both; otherwise the native row stays as it was.
 */
export function CatalogPersonal({
  grid,
  items,
  ...props
}: Parameters<typeof PersonalConnectors>[0] & { grid: CatalogGridState }) {
  const routed = items.flatMap((item) => {
    const route = grid.personalRoute(item.provider)

    return route ? [{ item, route }] : []
  })
  const direct = items.filter((item) => !routed.some((row) => row.item === item))

  return (
    <div className="contents [&>div]:contents [&>section>div]:contents [&>section]:contents">
      {direct.length > 0 && <PersonalConnectors {...props} items={direct} />}
      {routed.length > 0 && (
        <div className={CATALOG_GRID}>
          {routed.map(({ item, route }) => (
            <PersonalRow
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

function PersonalRow({
  grid,
  item,
  route,
  onOpenAccount,
}: {
  grid: CatalogGridState
  item: PersonalConnector
  route: NonNullable<ReturnType<CatalogGridState['personalRoute']>>
  onOpenAccount: (provider: PersonalConnector['provider']) => void
}) {
  const name = nameOf(item.provider)

  return (
    <ServiceRow
      slug={route.slug}
      name={name}
      text={item.summary}
      logo={<CloudLogo provider={item.provider} size={30} />}
      source={
        route.direct.length > 0 ? personalSource(item.provider, grid.googleClient) : 'plugins'
      }
      accounts={[
        ...route.direct.map(({ login, available }) => ({
          label: login,
          attention: available === false,
        })),
        ...grid.linesOf(route.slug),
      ]}
      onActivate={() => grid.pickPersonal(item.provider, onOpenAccount)}
    />
  )
}
