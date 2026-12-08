import { pluginsBrandText } from './brand'
import { COMPOSIO_NAME_PREFIX, offeredToTeam } from './composio-connections'
import { visibleCatalogRows } from './composio-google-migration'
import { composioNameSource } from './composio-name-source'
import { reachableCatalogConnection } from './composio-restricted-tools'
import {
  composioTeamNameSource,
  leavingAmong,
  listedTeamConnections,
} from './composio-team-connections'
import { connectionNames } from './connection-names'

import type { ComposioConnection } from './composio-connections'

/**
 * A member's reachable catalog rows, with the team connections that list them when asked. An
 * account whose deletion is asked for has none: no bot is given one, before any removal mark.
 */
export const catalogRowsOf = async (teamId: string, userId: string, team?: boolean) =>
  (await leavingAmong([userId])).size
    ? []
    : [
        ...(await visibleCatalogRows(teamId, userId)),
        ...(team ? await listedTeamConnections(teamId, userId) : []),
      ].filter((row) => reachableCatalogConnection(row))

/**
 * The views of a member's rows. A team connection (MEP-96) is named in the team's space and
 * shows its account only to an administrator (`role`). A row moved from the member's own
 * Google record names it (`olderRecord`), so the apps list that account once (MEP-297).
 */
export async function namedViews(
  userId: string,
  rows: ComposioConnection[],
  names: boolean,
  role?: string,
) {
  const byToolkit = Map.groupBy(rows, (row) =>
    row.space === 'team' ? `team:${row.teamId}:${row.toolkit}` : row.toolkit,
  )
  const views = new Map<
    string,
    { displayName: string; name: string | null; number: number | null }
  >()
  const hidden = (row: ComposioConnection) => row.space === 'team' && role !== 'ADMINISTRATOR'

  for (const group of byToolkit.values()) {
    const { toolkit, space, teamId } = group[0]!
    const service = `${COMPOSIO_NAME_PREFIX}${toolkit}`
    const source = !names
      ? undefined
      : space === 'team'
        ? await composioTeamNameSource(service, teamId, userId, role)
        : await composioNameSource(service, userId)
    const scope =
      space === 'team' ? `team:${teamId}:shared:${service}` : `personal:${userId}:${service}`

    if (source) {
      for (const view of await connectionNames(scope, source.label, source.load)) {
        const displayName =
          view.name === null && view.number !== null
            ? `${pluginsBrandText(source.label)} ${String(view.number)}`
            : view.displayName

        views.set(view.id, { displayName, name: view.name, number: view.number })
      }
    }
    for (const row of group) {
      const id = row._id.toHexString()

      if (!views.has(id)) {
        views.set(id, {
          displayName: (hidden(row) ? null : row.identity) ?? pluginsBrandText(row.serviceName),
          name: null,
          number: null,
        })
      }
    }
  }

  return rows.map((row) => {
    const id = row._id.toHexString()

    return {
      id,
      toolkit: row.toolkit,
      serviceName: pluginsBrandText(row.serviceName),
      identity: hidden(row) ? null : row.identity,
      ...(row.space === 'team' ? { space: 'team' as const } : {}),
      shareable: offeredToTeam(row),
      ...(row.space !== 'team' && row.migratedFrom?.kind === 'personal'
        ? { olderRecord: row.migratedFrom.id.toHexString() }
        : {}),
      status: row.status === 'active_key' ? ('active' as const) : row.status,
      createdAt: row.createdAt.toISOString(),
      ...((row.toolkit === 'sentry' || row.toolkit === 'posthog') && row.projectCandidate
        ? { project: row.projectBinding ? ('bound' as const) : ('pending' as const) }
        : {}),
      ...(row.genericKey ? { key: true as const } : {}),
      ...views.get(id)!,
    }
  })
}
