import { AppError } from '@/lib/errors'

import { ownedComposioConnection } from './composio-connections'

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
