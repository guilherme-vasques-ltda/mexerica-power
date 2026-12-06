import { useMemo } from 'react'

import { useBoxAvailable } from '../views/settings/useAgentDevices'

import { boxConnectorCatalog } from './box-connector-catalog'
import { hiddenNatives, useNativeNotReady } from './native-readiness'
import { useGithubAppProbe } from './use-github-app-ready'

import type { CatalogCategory } from '../views/addIntegrationCatalog'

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
