import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'

import { composioConnections, ownedComposioConnection } from './composio-connections'

export async function reconnectComposioId(args: {
  teamId: string
  userId: string
  toolkit: string
  reconnect?: string
}) {
  if (args.reconnect === undefined) return
  const connection = await ownedComposioConnection(args.teamId, args.userId, args.reconnect)

  if (connection?.toolkit !== args.toolkit) {
    throw new AppError(404, 'composio_connection_not_found', 'Connection not found')
  }

  return connection._id
}

/** The team connection an administrator reconnects: any of the team's, whoever authorized it. */
export async function reconnectTeamComposioId(args: {
  teamId: string
  toolkit: string
  reconnect?: string
}) {
  if (args.reconnect === undefined) return
  const connection = ObjectId.isValid(args.reconnect)
    ? await composioConnections().findOne({
        _id: new ObjectId(args.reconnect),
        teamId: args.teamId,
        space: 'team',
      })
    : null

  if (connection?.toolkit !== args.toolkit) {
    throw new AppError(404, 'composio_connection_not_found', 'Connection not found')
  }

  return connection._id
}

/** A team connection keeps what it had only for the very account it named; unknown is not the same. */
export const sameTeamIdentity = (previous: string | null, next: string | null) =>
  previous !== null && next !== null && previous === next
