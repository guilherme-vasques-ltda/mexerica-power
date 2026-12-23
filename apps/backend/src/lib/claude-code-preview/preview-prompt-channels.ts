// The channels a conversation is in. They change while its session runs, so they lead each
// turn (`withPageContext`) rather than sit in the system prompt a running agent reads once (#6232).

import { OWNER_QUESTION_LINE } from '@/lib/agent/db/channel-notes'
import { ownChats } from '@/lib/agent/db/bot-guests'
import { agentConversations } from '@/lib/agent/db/shared'

import type { GuestChat } from '@/lib/agent/db/bot-guests'

/** The channels this conversation is in, Slack's marked; none it is only a guest in (MEP-207). */
export async function channelsOf(sessionId: string) {
  const channels = await agentConversations()
    .find({ kind: 'channel', agentSessionIds: sessionId, archivedAt: { $exists: false } })
    .project<GuestChat & { sessionId: string; external?: string }>({
      _id: 0,
      sessionId: 1,
      external: 1,
      userId: 1,
      participantIds: 1,
      guestAgentIds: 1,
      guestSpans: 1,
    })
    .toArray()

  return ownChats(channels, sessionId)
}

// Ids only: a title is free text the channel's creator, maybe not the owner, chose.
const ids = (list: { sessionId: string }[]) => list.map((channel) => channel.sessionId).join(', ')

/** The channels this conversation is in as the turn starts, for the turn's lead. */
export async function channelsLine(sessionId: string): Promise<string | undefined> {
  const channels = await channelsOf(sessionId)

  if (channels.length === 0) return undefined
  const slack = channels.filter((channel) => channel.external)

  return [
    `Channels you are in: ${ids(channels)}.`,
    slack.length ? `Slack or Telegram chats among them: ${ids(slack)}.` : '',
    'Only channel_post reaches the people there.',
    // The rule most often lost once the system prompt is compacted or never given (#6575).
    OWNER_QUESTION_LINE,
  ]
    .filter(Boolean)
    .join(' ')
}
