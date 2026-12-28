import { isTeamIntegrationsActive } from '../../lib/connectorScopeCrumb.ts'
import { DEVICE_APPS_PAGE } from '../device-apps/page.ts'
import { MARKETPLACE_PAGE } from '../marketplace/page.ts'

export const CATALOG_TABS = [
  'team.integrations',
  'team.plugins',
  DEVICE_APPS_PAGE,
  MARKETPLACE_PAGE,
] as const

export type CatalogTab = (typeof CATALOG_TABS)[number]

/** The Catalog tab a page key shows, or null when the page is not in the Catalog. */
export function catalogTabOf(active: string): CatalogTab | null {
  if (isTeamIntegrationsActive(active)) return 'team.integrations'

  return CATALOG_TABS.find((tab) => tab === active) ?? null
}
