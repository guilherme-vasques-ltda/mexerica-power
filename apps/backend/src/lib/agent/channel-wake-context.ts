import { CHANNEL_GUIDE_NOTE, eligibleChannelGuide, renderChannelGuide } from './channel-guide'
import { guestChat } from './db/bot-guests'
import { unansweredNotice } from './db/channel-notes'
import { agentConversations } from './db/shared'

import type { readChannelMessages } from './db/channels'
import type { AgentConversation } from './db/shared'

/** After fetching posts, check that the receiving Bot still belongs to the channel. */
export async function latestWakeGuide(
  channel: AgentConversation,
  agentSessionId: string,
  ownerId: string,
  teamId?: string,
) {
  const current =
    teamId && eligibleChannelGuide(channel)
      ? await agentConversations().findOne({
          _id: channel._id,
          teamId,
          agentSessionIds: agentSessionId,
        })
      : null

  return current && !guestChat(current, agentSessionId, ownerId)
    ? renderChannelGuide(current)
    : undefined
}

/** The post was already read. Keep it and fetch the channel’s current guide independently. */
export async function hydrateChannelReminder(
  channelId: string,
  renderedText: string,
  agentSessionId: string,
  ownerId: string,
  teamId?: string,
) {
  if (!teamId) return undefined
  const channel = await agentConversations().findOne({
    sessionId: channelId,
    teamId,
    kind: 'channel',
    agentSessionIds: agentSessionId,
  })

  if (!channel || guestChat(channel, agentSessionId, ownerId)) return undefined
  const start = renderedText.indexOf('\n<channel-message>\n')

  if (start < 0) return undefined
  const guide = renderChannelGuide(channel)

  return [
    unansweredNotice(channel),
    ...(guide ? [CHANNEL_GUIDE_NOTE, guide.content] : []),
    renderedText.slice(start + 1),
  ].join('\n\n')
}

export function channelPage(
  page: Awaited<ReturnType<typeof readChannelMessages>>,
  guide: ReturnType<typeof renderChannelGuide>,
): string {
  const files = page.messages.some((message) => message.uploads)

  return JSON.stringify(
    {
      ...(guide ? { channelGuide: { ...guide, note: CHANNEL_GUIDE_NOTE } } : {}),
      ...page,
      messages: page.messages.map(({ uploads, ...message }) =>
        uploads
          ? {
              ...message,
              files: uploads.length,
              getFiles: { tool: 'channel_read', before: message.index + 1, limit: 1 },
            }
          : message,
      ),
      note:
        [
          page.note,
          files &&
            'The files of these posts are not on this runtime yet: before answering, call channel_read with the getFiles arguments of each post that has files. A call without them returns only newer posts, never these files.',
          page.more && 'More was posted: call channel_read for the rest.',
        ]
          .filter(Boolean)
          .join(' ') || undefined,
    },
    null,
    2,
  )
}
