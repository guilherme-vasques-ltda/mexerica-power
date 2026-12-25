import { agentConversations } from '@/lib/agent/db'
import { attentionInputRequests } from '@/lib/agent/db/pending-decision'
import { hasActiveAgentRunForSession } from '@/lib/agent/run-admission'
import { getMyTeams } from '@/lib/identity/teams'
import { NOT_BERGA } from '@/mexerica/berga/marker'
import { NOT_PROJECT_BOT } from '@/mexerica/projects/bot-marker'
import { accountDeletionRequested } from '@/mexerica/voice/key-store'

import type { ExternalConnection } from './collections'

const NAME_LIMIT = 200

export type ExternalBotState = 'working' | 'waiting_for_you' | 'idle'

/** The person's own Bots in one team, as they stand now: never a teammate's, archived or Berga. */
function ownBots(userId: string, teamId: string, only?: string[]) {
  return agentConversations()
    .find(
      {
        userId,
        teamId,
        kind: { $ne: 'channel' },
        avatar: { $type: 'string' },
        archivedAt: { $exists: false },
        external: { $exists: false },
        botTopicOf: { $exists: false },
        ...NOT_BERGA,
        ...NOT_PROJECT_BOT,
        ...(only ? { sessionId: { $in: only } } : {}),
      },
      { projection: { sessionId: 1, title: 1, inputRequests: 1, botOnboarding: 1 } },
    )
    .sort({ title: 1, sessionId: 1 })
    .toArray()
}

const botName = (title: string) => Array.from(title).slice(0, NAME_LIMIT).join('')

export type BotChoice = { id: string; name: string }
export type TeamChoice = { id: string; name: string; bots: BotChoice[] }

/** The teams where the person has Bots to share, with those Bots. */
async function shareableTeams(userId: string): Promise<TeamChoice[]> {
  const teams = await Promise.all(
    (await getMyTeams(userId)).map(async (team) => ({
      id: team.id,
      name: team.name,
      bots: (await ownBots(userId, team.id)).map((bot) => ({
        id: bot.sessionId,
        name: botName(bot.title),
      })),
    })),
  )

  return teams.filter((team) => team.bots.length > 0)
}

/** What the person may share now: nothing once they asked to delete the account. */
export async function choicesOf(userId: string) {
  const closing = await accountDeletionRequested(userId)

  return { closing, teams: closing ? [] : await shareableTeams(userId) }
}

export const sharedBotNames = async (connection: ExternalConnection) =>
  (await ownBots(connection.userId, connection.teamId, connection.botIds)).map((bot) =>
    botName(bot.title),
  )

/** Name and state of the chosen Bots. It only reads: no Bot wakes and nothing is marked as seen. */
export async function readSharedBots(connection: ExternalConnection) {
  const bots = await ownBots(connection.userId, connection.teamId, connection.botIds)

  return Promise.all(
    bots.map(async (bot) => {
      const working = await hasActiveAgentRunForSession(connection.userId, bot.sessionId)
      const waiting = attentionInputRequests(bot).length > 0
      const idle: ExternalBotState = waiting ? 'waiting_for_you' : 'idle'

      return { name: botName(bot.title), state: working ? ('working' as const) : idle }
    }),
  )
}
