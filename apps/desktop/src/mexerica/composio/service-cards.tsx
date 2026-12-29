import { credentialsFor } from '../../views/settings/personalAccounts'
import { nameOf } from '../../views/settings/personalCredentials'

import { personalSource } from './card-source'
import { CatalogPersonal } from './CatalogPersonal'
import { ServiceRow } from './CatalogServiceRow'
import { ConnectionLogo } from './ConnectionLogo'

import type { BrowseCard } from './browse-card'
import type { CatalogGridState } from './use-catalog-grid'
import type { PersonalCredential, PersonalCredentialProvider } from '../../types'
import type { PersonalConnector } from '../../views/settings/personalCredentials'

type Service = CatalogGridState['services'][number]

/** The catalog services as cards of the grid, with what the tabs and the sort read. */
export function serviceCards(grid: CatalogGridState, services: readonly Service[]): BrowseCard[] {
  return services.map((service) => ({
    key: `plugins-${service.slug}`,
    name: service.name,
    source: 'plugins',
    ...grid.flags(service.slug),
    node: (
      <ServiceRow
        key={`plugins-${service.slug}`}
        slug={service.slug}
        name={service.name}
        text={service.text}
        logo={
          <ConnectionLogo
            teamId={grid.teamId}
            toolkit={service.slug}
            name={service.name}
            logoUrl={service.logoUrl ?? null}
            size={30}
            lazyImage
          />
        }
        accounts={grid.linesOf(service.slug)}
        onActivate={() => grid.open(service)}
      />
    ),
  }))
}

/** The member's own accounts of a category, with any one the team shares on the same card. */
export function personalCards({
  grid,
  items,
  credentials,
  onOpenAccount,
}: {
  grid: CatalogGridState
  items: readonly PersonalConnector[]
  credentials: PersonalCredential[] | null
  onOpenAccount: (provider: PersonalCredentialProvider) => void
}): BrowseCard[] {
  return items.map((item) => ({
    key: item.provider,
    name: nameOf(item.provider),
    source:
      grid.personalRoute(item.provider)?.direct.length === 0
        ? 'plugins'
        : personalSource(item.provider, grid.googleClient),
    connected:
      grid.nativeShared(item.provider) ||
      credentialsFor(credentials, item.provider, grid.teamId).length > 0 ||
      (grid.personalRoute(item.provider)?.plugin.length ?? 0) > 0,
    shared: grid.nativeShared(item.provider),
    node: (
      <CatalogPersonal
        key={item.provider}
        grid={grid}
        hideHeading
        teamId={grid.teamId}
        items={[item]}
        onOpenAccount={onOpenAccount}
      />
    ),
  }))
}
