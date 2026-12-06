import { COMPOSIO_NAME_PREFIX, PERSONAL_ROWS, composioConnections } from './composio-connections'
import { inUseCatalogRows } from './composio-google-live'
import { deletedTeams } from './live-teams'
import { pullNames } from './team-data/sign-in-erasure'

import type { createComposioConnectionStore } from './composio-connection-flow'

/**
 * Names and numbers (MEP-74) of a member's catalog connections of one service, in their private
 * space: only the rows the catalog shows, so a hidden or orphaned moved row is neither listed nor renamed.
 */
export async function composioNameSource(service: string, userId: string) {
  if (!service.startsWith(COMPOSIO_NAME_PREFIX)) return
  const toolkit = service.slice(COMPOSIO_NAME_PREFIX.length)
  const load = () =>
    composioConnections()
      .find(
        { userId, toolkit, ...PERSONAL_ROWS },
        {
          projection: {
            serviceName: 1,
            identity: 1,
            createdAt: 1,
            teamId: 1,
            migratedName: 1,
            toolkit: 1,
            migratedFrom: 1,
            composioAccountId: 1,
          },
          sort: { createdAt: 1 },
        },
      )
      .toArray()
      .then(inUseCatalogRows)
  const rows = await load()
  const label = rows[0]?.serviceName ?? toolkit

  return {
    label,
    load: async () => {
      const found = await load()
      // A deleted team's connections keep their names until the erasure, but no one renames them.
      const deleted = await deletedTeams(found.map((row) => row.teamId))

      return found.map(({ _id, identity, createdAt, teamId, migratedName }) => {
        const live = !deleted.has(teamId)

        return {
          id: _id.toHexString(),
          createdAt,
          fallback: identity ?? label,
          ...(migratedName ? { initial: migratedName } : {}),
          visible: live,
          editable: live,
          ...(live ? {} : { outsideSpace: true }),
        }
      })
    },
  }
}

/** Removes one sign-in, then its name: once it is gone, nothing says which team it was in. */
export async function removeNamed(
  store: Pick<ReturnType<typeof createComposioConnectionStore>, 'remove'>,
  teamId: string,
  userId: string,
  id: string,
) {
  await store.remove(teamId, userId, id)
  await pullNames([id])
}
