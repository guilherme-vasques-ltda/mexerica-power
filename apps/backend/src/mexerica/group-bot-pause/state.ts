import { notebookMemberKey } from '@/lib/agent/db/participants'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'

import type { AgentConversation } from '@/lib/agent/db/shared'

export type GroupBotPause = {
  version: string
  /** First index the Bot may be woken for after resuming. */
  skipBefore: number
  paused?: { at: Date; from: number }
}

export const groupBotMembershipField = (botId: string) =>
  `notebookEpochs.${notebookMemberKey('bot', botId)}`

export const groupBotPauseField = (botId: string) => `groupBotPauses.${botId}`

export const groupBotPause = (
  channel: Pick<AgentConversation, 'groupBotPauses'>,
  botId: string,
): GroupBotPause | undefined => channel.groupBotPauses?.[botId]

/** Recheck the room: a wake may have waited behind a turn, reconnect, or routing lookup. */
export async function currentGroupBotPause(
  channel: Pick<AgentConversation, 'sessionId' | 'teamId'>,
  botId: string,
) {
  const current = await agentConversations().findOne(
    { sessionId: channel.sessionId, teamId: channel.teamId, kind: 'channel' },
    {
      projection: {
        agentSessionIds: 1,
        archivedAt: 1,
        [groupBotPauseField(botId)]: 1,
        [groupBotMembershipField(botId)]: 1,
      },
    },
  )

  return {
    unavailable: !current?.agentSessionIds?.includes(botId) || Boolean(current.archivedAt),
    state: current && groupBotPause(current, botId),
    version: current ? groupBotWakeVersion(current, botId) : undefined,
  }
}

type WakeRoom = Pick<AgentConversation, 'groupBotPauses' | 'notebookEpochs'>

export function groupBotWakeVersion(channel: WakeRoom, botId: string) {
  const version = groupBotPause(channel, botId)?.version
  const membership = channel.notebookEpochs?.[notebookMemberKey('bot', botId)]

  return membership ? `${membership}:${version ?? ''}` : version
}

export function groupBotWakeAllowed(
  channel: WakeRoom,
  botId: string,
  version: string | undefined,
) {
  return !groupBotPause(channel, botId)?.paused && groupBotWakeVersion(channel, botId) === version
}

/** Leaving during a pause discards its backlog even if the same agent is invited again. */
export async function discardedGroupBotPosts(channelId: string, botId: string) {
  const room = await agentConversations().findOne(
    { sessionId: channelId, [`${groupBotPauseField(botId)}.paused`]: { $exists: true } },
    { projection: { userId: 1 } },
  )

  if (!room) return {}
  const latest = await agentMessages().findOne(
    { sessionId: channelId, userId: room.userId },
    { sort: { index: -1 }, projection: { index: 1 } },
  )

  return latest ? { $max: { [`agentReadIndex.${botId}`]: latest.index } } : {}
}
