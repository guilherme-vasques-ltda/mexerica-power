import { AppError } from '@/lib/errors'

import { composioConnections } from './composio-connections'
import { catalogConnectionKey } from './connection-policy'
import {
  closeConnectionPoliciesExcept,
  ensureConnectionPolicyIndexes,
} from './connection-policy-store'
import { stoppedTeamRow } from './composio-reconnect'

import type { ComposioConnection, PendingConnection } from './composio-connections'
import type { ClientSession } from 'mongodb'

/**
 * A stopped team connection reconnected in place (MEP-96): it keeps its id, so its name and
 * number, and its new authorizer is who reconnected. Nothing the provider returns proves the
 * account is the same one, so the list is emptied and every bot's choice closed, as for a new
 * connection. Refused when the stopped row is gone or no longer stopped. Undefined for any
 * other attempt, which adopts a new row.
 */
export async function teamReconnectWrite(
  pending: PendingConnection,
  connection: ComposioConnection,
  asNew?: boolean,
) {
  if (pending.space !== 'team' || !pending.reconnectOf || asNew) return
  const replaces = pending.reconnectOf

  await ensureConnectionPolicyIndexes()

  return async (session: ClientSession) => {
    const { _id, createdAt, ...fields } = connection
    const row = await composioConnections().findOneAndUpdate(
      stoppedTeamRow(connection.teamId, replaces, connection.toolkit),
      {
        $set: { ...fields, memberAllowList: [], listedAs: {} },
        $unset: { orphanedAt: '', sharedAt: '' },
        $inc: { listRevision: 1 },
      },
      { session, returnDocument: 'after' },
    )

    if (!row) return new AppError(404, 'composio_connection_not_found', 'Connection not found')
    await closeConnectionPoliciesExcept(
      catalogConnectionKey(row._id.toHexString()),
      () => Promise.resolve(false),
      connection.authorizedBy ?? '',
      session,
    )
    Object.assign(connection, row)

    return undefined
  }
}
