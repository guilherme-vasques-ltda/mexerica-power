import { authenticateToken, getTeamMembership } from '@/lib/identity'

export type StreamAccess = {
  token: string
  sessionId: string
  userId: string
  teamId: string
  botId: string
}

/** The default recheck: the same live app session, team membership and bot ownership. */
export const stillAllowedOf =
  (ownBot: (userId: string, teamId: string, botId: string) => Promise<boolean>) =>
  async ({ token, sessionId, userId, teamId, botId }: StreamAccess): Promise<boolean> => {
    const identity = await authenticateToken(token)

    return (
      identity?.user.id === userId &&
      'sessionId' in identity &&
      identity.sessionId === sessionId &&
      Boolean(await getTeamMembership(userId, teamId)) &&
      (await ownBot(userId, teamId, botId))
    )
  }
