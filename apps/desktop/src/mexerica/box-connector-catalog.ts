import { useMemo } from 'react'

import { AVAILABLE_CATALOG } from '../views/addIntegrationCatalog'
import { useBoxAvailable } from '../views/settings/useAgentDevices'

import { useGithubAppProbe } from './use-github-app-ready'
import { hiddenNatives, useNativeNotReady } from './native-readiness'

import type { CatalogCategory } from '../views/addIntegrationCatalog'

const withoutBox = AVAILABLE_CATALOG.map((category) => ({
  ...category,
  items: category.items.filter((item) => item.key !== 'instabox'),
}))

export function boxConnectorCatalog(boxAvailable: boolean) {
  return boxAvailable ? AVAILABLE_CATALOG : withoutBox
}

/** The native cards the grid offers: no computers without the service, nothing the server cannot connect. */
export function useConnectorCatalog(
  installed: ReadonlySet<string>,
  teamId?: string,
): CatalogCategory[] {
  useGithubAppProbe(teamId)
  const notReady = useNativeNotReady()
  const catalog = boxConnectorCatalog(useBoxAvailable())

  return useMemo(() => {
    const hidden = hiddenNatives(notReady, installed)

    return catalog.map((category) => ({
      ...category,
      items: category.items.filter((item) => !hidden.has(item.key)),
    }))
  }, [catalog, installed, notReady])
}
