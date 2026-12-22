import { getMyTeams } from '@/lib/identity/teams'

import { sharedBotNames } from './bots'
import { destinationHost } from './pages'
import { connectionsOf, grantHolder } from './store'

/** One connected app as its owner sees it. */
export type ConnectionView = {
  id: string
  /** What the app calls itself, or null when it gave no name. */
  app: string | null
  /** The host its access goes to, or null for an app on the person's computer. */
  destination: string | null
  team: string
  bots: string[]
  grantedAt: string
  expiresAt: string
  lastReadAt: string | null
}

/** The connections that still open something, newest first. */
export async function connectionViews(userId: string): Promise<ConnectionView[]> {
  const connections = await connectionsOf(userId)

  if (!connections.length) return []
  const teams = new Map((await getMyTeams(userId)).map((team) => [team.id, team.name]))
  const views = await Promise.all(
    connections.map(async (connection) => {
      const team = teams.get(connection.teamId)

      if (team === undefined || !(await grantHolder(connection))) return []

      return {
        id: connection._id,
        app: connection.clientName,
        destination: destinationHost(connection.redirectUri),
        team,
        bots: await sharedBotNames(connection),
        grantedAt: connection.grantedAt.toISOString(),
        expiresAt: connection.expiresAt.toISOString(),
        lastReadAt: connection.lastUsedAt?.toISOString() ?? null,
      }
    }),
  )

  return views.flat()
}
