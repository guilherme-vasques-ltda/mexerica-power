import { useMemo } from 'react'

import { useInstaboxOffered } from './box-capability-query'
import { boxConnectorCatalog } from './box-connector-catalog'
import { replacedByOfficial } from './composio/catalog-dedupe'
import { hiddenNatives, useNativeNotReady } from './native-readiness'
import { useOfficialMcp } from './official-mcp/use-official-mcp'
import { useGithubAppProbe } from './use-github-app-ready'

import type { CatalogCategory } from '../views/addIntegrationCatalog'

/** The native cards the grid offers: no computers without the service, nothing the server cannot connect. */
export function useConnectorCatalog(
  installed: ReadonlySet<string>,
  teamId?: string,
): CatalogCategory[] {
  useGithubAppProbe(teamId)
  const notReady = useNativeNotReady()
  const catalog = boxConnectorCatalog(useInstaboxOffered())

  return useMemo(() => {
    const hidden = hiddenNatives(notReady, installed)

    return catalog.map((category) => ({
      ...category,
      items: category.items.filter((item) => !hidden.has(item.key)),
    }))
  }, [catalog, installed, notReady])
}

/** The Connectors grid's and its search's cards: none that an official connector replaces. */
export function useGridCatalog(installed: ReadonlySet<string>, teamId: string): CatalogCategory[] {
  const catalog = useConnectorCatalog(installed, teamId)
  const replaced = [...replacedByOfficial(useOfficialMcp(teamId) ?? [])].join()

  return useMemo(() => {
    const hidden = new Set(replaced.split(','))

    return catalog.map((category) => ({
      ...category,
      items: category.items.filter((item) => !hidden.has(item.key)),
    }))
  }, [catalog, replaced])
}
