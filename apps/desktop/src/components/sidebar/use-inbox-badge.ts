import { useAttention } from '../../mexerica/berga/useAttention'
import { useMentionNotifications } from '../../views/inbox/mentionNotification'
import { useChannelMentions } from '../../views/inbox/useChannelMentions'
import { useInboxCount } from '../../views/inbox/useInbox'

/**
 * The Inbox tab's badge: how many questions wait on the viewer, the chats
 * and agents that @mention them (announcing each new one and each invite), and the
 * Tasks that failed or routines that were paused.
 */
export function useInboxBadge(teamId: string): number {
  const mentions = useChannelMentions(teamId)
  const attention = useAttention(teamId).items?.length ?? 0

  useMentionNotifications(teamId, mentions)

  const listed = mentions?.filter((mention) => !mention.invited).length ?? 0

  return useInboxCount(teamId) + listed + attention
}
