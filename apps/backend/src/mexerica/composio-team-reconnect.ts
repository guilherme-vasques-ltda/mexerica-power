import { AppError } from '@/lib/errors'

import { administratorNow } from './composio-connection-slots'
import { composioConnections } from './composio-connections'
import { catalogConnectionKey } from './connection-policy'
import {
  closeConnectionPoliciesExcept,
  ensureConnectionPolicyIndexes,
} from './connection-policy-store'
import { stoppedTeamRow } from './composio-reconnect'
import { queueRevocation } from './composio-revocation-queue'

import type { ComposioConnection, PendingConnection } from './composio-connections'
import type { ClientSession } from 'mongodb'

/** What only the connected account brings; absent on the new one, it must not outlive the old. */
const ACCOUNT_FIELDS = ['projectCandidate', 'projectBinding', 'genericKey', 'membership'] as const

/**
 * How a team attempt is written, in the adoption's transaction (MEP-96). The role read at the
 * door is older than the provider's answer, so someone demoted meanwhile writes nothing.
 * A stopped team connection reconnected in place keeps its id, so its name and number, and its
 * new authorizer is who reconnected. Nothing the provider returns proves the account is the
 * same one, so the list is emptied and every bot's choice closed, as for a new connection, and
 * whatever the new account does not bring (its kind of key, its project) is cleared.
 * Refused when the stopped row is gone or no longer stopped. Undefined for a personal attempt.
 */
export async function teamAdoption(
  pending: PendingConnection,
  connection: ComposioConnection,
  asNew?: boolean,
) {
  if (pending.space !== 'team') return
  const replaces = asNew ? undefined : pending.reconnectOf

  if (replaces) await ensureConnectionPolicyIndexes()

  return async (session: ClientSession) => {
    if (!(await administratorNow(pending.teamId, pending.userId, session))) {
      return new AppError(403, 'forbidden', 'Only an administrator connects for the team')
    }
    if (!replaces) {
      await composioConnections().insertOne(connection, { session })

      return undefined
    }
    const { _id, createdAt, ...fields } = connection
    const target = stoppedTeamRow(
      connection.teamId,
      replaces,
      connection.toolkit,
      pending.reconnectRevision,
    )
    const previous = await composioConnections().findOne(target, { session })

    if (!previous) return new AppError(404, 'composio_connection_not_found', 'Connection not found')
    const row = await composioConnections().findOneAndUpdate(
      target,
      {
        $set: { ...fields, memberAllowList: [], listedAs: {} },
        $unset: {
          orphanedAt: '',
          sharedAt: '',
          ...Object.fromEntries(
            ACCOUNT_FIELDS.filter((key) => fields[key] === undefined).map((key) => [key, '']),
          ),
        },
        $inc: { listRevision: 1 },
      },
      { session, returnDocument: 'after' },
    )

    if (!row) return new AppError(404, 'composio_connection_not_found', 'Connection not found')
    if (previous.composioAccountId && previous.composioAccountId !== connection.composioAccountId)
      await queueRevocation(
        previous.composioAccountId,
        { teamId: connection.teamId, userId: previous.authorizedBy ?? pending.userId },
        'team_removed',
        session,
      )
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
