// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { groupBotPauseView } from '@/mexerica/group-bot-pause/view'
import { isPublicBot } from '@/mexerica/public-bots'
import { runtimeProvider } from '@/lib/claude-code-preview/runtime-provider'

import { derivedAvatar } from '../bot-avatars'
import { fetchDirectoryUsers } from '../directory'

import { agentConversations } from './shared'

import type { ChannelFields } from './channels'
import type { AgentConversation } from './shared'

type AgentSession = Pick<
  AgentConversation,
  'sessionId' | 'userId' | 'title' | 'avatar' | 'avatarBackground' | 'agentRuntime' | 'public'
>

/** The sessions of the agents in these channels, all of one team, in one read. */
export async function channelAgentSessions(
  channels: ChannelFields[],
  teamId: string | undefined,
): Promise<AgentSession[]> {
  const ids = [...new Set(channels.flatMap((channel) => channel.agentSessionIds ?? []))]

  if (ids.length === 0) return []

  return agentConversations()
    .find({ sessionId: { $in: ids }, teamId })
    .project<AgentSession>({
      _id: 0,
      sessionId: 1,
      userId: 1,
      title: 1,
      avatar: 1,
      avatarBackground: 1,
      agentRuntime: 1,
      public: 1,
    })
    .toArray()
}

/** The channel's agents as their sessions. A deleted session drops out. */
export async function listChannelAgents(channel: AgentConversation) {
  const sessions = await channelAgentSessions([channel], channel.teamId)
  const owners = await fetchDirectoryUsers(
    channel.group ? sessions.map((session) => session.userId) : [],
  )

  return channelAgents(channel, sessions, owners).map((agent) => ({
    ...agent,
    ...groupBotPauseView(channel, agent.sessionId),
    ...(channel.leadAgentSessionId === agent.sessionId ? { groupLead: true as const } : {}),
  }))
}

/** The channel's agents among `sessions`, in its order, each with its owner's name when known. */
export function channelAgents(
  channel: ChannelFields,
  sessions: AgentSession[],
  owners: Awaited<ReturnType<typeof fetchDirectoryUsers>> = {},
) {
  const byId = new Map(sessions.map((session) => [session.sessionId, session]))

  return (channel.agentSessionIds ?? []).flatMap((id) => {
    const session = byId.get(id)
    const owner = session && owners[session.userId]
    const ownerName = owner?.name || owner?.username

    return session
      ? [
          {
            sessionId: id,
            title: session.title,
            ownerId: session.userId,
            ...(ownerName ? { ownerName } : {}),
            mentionModes: true as const,
            ...(channel.guestAgentIds?.includes(id) && !isPublicBot(session)
              ? { inactiveGuest: true as const }
              : {}),
            // A Task has no stored face; in a channel it wears the one its id derives.
            avatar: session.avatar ?? derivedAvatar(id),
            ...(session.avatarBackground ? { avatarBackground: session.avatarBackground } : {}),
            provider: runtimeProvider(session.agentRuntime),
          },
        ]
      : []
  })
}
