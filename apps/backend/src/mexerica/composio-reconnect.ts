import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'

import { composioConnections, ownedComposioConnection } from './composio-connections'
import { normalizeId } from './composio-departure-marks'

/** A team connection stopped when its authorizer left, the only kind a team reconnection takes. */
export const stoppedTeamRow = (teamId: string, id: ObjectId, toolkit: string) => ({
  _id: id,
  teamId: normalizeId(teamId),
  space: 'team' as const,
  toolkit,
  orphanedAt: { $exists: true },
  // A moved Figma row follows its binding, reconnected on the older screen (MEP-99).
  migratedFrom: { $exists: false },
})

const teamConnection = (teamId: string, id: string, toolkit: string) =>
  ObjectId.isValid(id)
    ? composioConnections().findOne(stoppedTeamRow(teamId, new ObjectId(id), toolkit))
    : null

export async function reconnectComposioId(args: {
  teamId: string
  userId: string
  toolkit: string
  reconnect?: string
  space?: 'team'
}) {
  if (args.reconnect === undefined) return
  const connection =
    args.space === 'team'
      ? await teamConnection(args.teamId, args.reconnect, args.toolkit)
      : await ownedComposioConnection(args.teamId, args.userId, args.reconnect)

  if (connection?.toolkit !== args.toolkit) {
    throw new AppError(404, 'composio_connection_not_found', 'Connection not found')
  }

  return connection._id
}
