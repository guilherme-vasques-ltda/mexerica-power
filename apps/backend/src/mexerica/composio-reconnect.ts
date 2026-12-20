import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'

import { composioConnections, ownedComposioConnection } from './composio-connections'
import { normalizeId } from './composio-departure-marks'

const teamRowScope = (teamId: string, id: ObjectId, toolkit: string) => ({
  _id: id,
  teamId: normalizeId(teamId),
  space: 'team' as const,
  toolkit,
  // A moved Figma row follows its binding, reconnected on the older screen (MEP-99).
  migratedFrom: { $exists: false },
})

const stoppedOrExpired = {
  $or: [{ orphanedAt: { $exists: true } }, { status: 'needs_reconnect' as const }],
}

export const stoppedTeamRow = (teamId: string, id: ObjectId, toolkit: string, revision?: Date) => ({
  ...teamRowScope(teamId, id, toolkit),
  ...(revision ? { updatedAt: revision, ...stoppedOrExpired } : { orphanedAt: { $exists: true } }),
})

const teamConnection = (teamId: string, id: string, toolkit: string) =>
  ObjectId.isValid(id)
    ? composioConnections().findOne({
        ...teamRowScope(teamId, new ObjectId(id), toolkit),
        ...stoppedOrExpired,
      })
    : null

export async function reconnectComposioTarget(args: {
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

  return {
    reconnectOf: connection._id,
    ...(args.space === 'team' ? { reconnectRevision: connection.updatedAt } : {}),
  }
}
