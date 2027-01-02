// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useAttention } from '../../mexerica/berga/useAttention'
import { useCloudKeysAuto } from '../../mexerica/cloud-keys/useCloudKeysAuto'
import { waitingMessages } from '../../mexerica/held-messages/contract'
import { useHeldMessages } from '../../mexerica/held-messages/useHeldMessages'
import { usePersonalInbox } from '../../mexerica/personal-inbox/queries'
import { unreadCount } from '../../mexerica/personal-inbox/view'
import { useMentionNotifications } from '../../views/inbox/mentionNotification'
import { useChannelMentions } from '../../views/inbox/useChannelMentions'
import { useInboxCount, useInboxListing } from '../../views/inbox/useInbox'

import { useBotPostNotifications } from './use-bot-post-notifications'

/**
 * The Inbox tab's badge: how many questions wait on the viewer, the chats
 * and agents that @mention them (announcing each new one and each invite), and the
 * Tasks that failed, routines that were paused, messages held for the viewer to decide and what is
 * unread in their own Slack and Asana.
 */
export function useInboxBadge(teamId: string): number {
  const mentions = useChannelMentions(teamId)
  const chats = useBotPostNotifications(teamId)
  const attention = useAttention(teamId).items?.length ?? 0
  const held = waitingMessages(useHeldMessages(teamId)).length
  const personal = unreadCount(usePersonalInbox(teamId).data)

  useMentionNotifications(teamId, mentions)
  useCloudKeysAuto(teamId, useInboxListing(teamId).data)

  const listed = mentions?.filter((mention) => !mention.invited).length ?? 0

  return useInboxCount(teamId, chats) + listed + attention + held + personal
}
