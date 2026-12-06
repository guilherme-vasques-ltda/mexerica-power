import { AppError } from '@/lib/errors'

import { withTeamRow } from './composio-connection-slots'
import { catalogRowsOf } from './composio-connection-views'
import { closingMigratedStore } from './composio-google-migrated'
import { teamConnectionsOn } from './composio-team-connections'
import { connectionPolicyStoreIn, ensureConnectionPolicyIndexes } from './connection-policy-store'

import type { ConnectionPolicyStore } from './connection-policy-store'

const CATALOG_KEY = /^composio:([0-9a-f]{24})$/u

/**
 * The bot screen's store once a connection can change space (MEP-96). Sharing one and taking it
 * back close the other members' choices under the team's row. A choice that opens one takes that
 * row as well and, holding it, looks again at whether the member still reaches the connection:
 * a save that read it before the change is refused, never written after the choices were closed.
 * Closing needs none of this, and a server without team connections saves as before.
 */
export const scopeHeldStore = (inner: ConnectionPolicyStore): ConnectionPolicyStore => ({
  read: (pair) => inner.read(pair),
  async save(pair, policy, expectedRevision, actor) {
    const id =
      policy.mode !== 'none' && teamConnectionsOn()
        ? CATALOG_KEY.exec(pair.connection)?.[1]
        : undefined

    if (!id) return inner.save(pair, policy, expectedRevision, actor)
    await ensureConnectionPolicyIndexes()
    let saved: Awaited<ReturnType<ConnectionPolicyStore['save']>> = null

    await withTeamRow(pair.teamId, async (session) => {
      const store = connectionPolicyStoreIn(session)

      saved = null
      // No change of space or of the list commits while the row is held, so this read is current.
      const reached = (await catalogRowsOf(pair.teamId, actor, true)).some(
        (row) => row._id.toHexString() === id,
      )

      if (!reached) throw new AppError(404, 'not_found', 'Connection not found')
      if (((await store.read(pair))?.revision ?? 0) !== expectedRevision) return
      saved = await store.save(pair, policy, expectedRevision, actor)
    })

    return saved
  },
})

/** What the bot screen saves through: a closed choice closes both keys of a moved account too. */
export const botScreenStore = scopeHeldStore(closingMigratedStore)
