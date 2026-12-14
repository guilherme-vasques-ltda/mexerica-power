import { catalogStartRoute } from '../composio/contract.ts'

import type { CatalogCapabilities } from '../composio/contract.ts'
import type { TeamConnection } from '../composio/team-contract.ts'

export function sharedReconnectTargets(
  rows: TeamConnection[],
  appName: string,
  role: string | undefined,
  capabilities?: CatalogCapabilities,
) {
  if (role !== 'ADMINISTRATOR' || capabilities?.teamReconnect !== true) return []

  return rows.filter(
    (row) =>
      row.admin &&
      row.serviceName === appName &&
      (row.stopped || row.status === 'needs_reconnect') &&
      catalogStartRoute(row.toolkit) === 'start',
  )
}
