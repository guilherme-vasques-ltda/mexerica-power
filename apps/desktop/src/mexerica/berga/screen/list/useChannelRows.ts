import { useAgentSessions } from '../../../../components/sidebar/agentSessions'
import { chatSidebarItem } from '../../../../components/sidebar/chat-item'
import { useAgentUnreadSessions } from '../../../../lib/agentUnreadSessions'
import { listsAsChannel } from '../../../channels/channel'
import { sharedListing } from '../../../conversation-lifecycle/sharedListing'

import type { AgentConversation } from '../../../../api'
import type { ItemMenuRequest, SidebarLifecycle } from '../../../../components/sidebar/types'

const keyOf = (chat: AgentConversation) => `agent-session:${chat.sessionId}`

/**
 * What goes under Channels: the active ones, whatever the Agents' filter shows. Outside "Active"
 * they come from the whole list, which the Inbox badge polls already.
 */
export function useChannelRows({
  teamId,
  sessions,
  lifecycle,
  openId,
  onItemMenu,
}: {
  teamId: string
  /** The rows of the Agents' filter. */
  sessions: AgentConversation[]
  lifecycle?: SidebarLifecycle
  openId: string | null
  onItemMenu: (menu: ItemMenuRequest) => void
}) {
  const { data: whole } = useAgentSessions(teamId)
  const unread = useAgentUnreadSessions()
  const filtered = Boolean(lifecycle?.enabled) && lifecycle?.filter !== 'active'
  const active = filtered ? (sharedListing(whole, 'active')?.rows ?? []) : sessions
  const channels = active.filter(listsAsChannel)

  return {
    channels,
    keys: new Set(channels.map(keyOf)),
    onMenu: (conversation: AgentConversation, at: { x: number; y: number }) =>
      onItemMenu({
        ...at,
        fixed: true,
        item: chatSidebarItem({
          conversation,
          teamId,
          active: conversation.sessionId === openId,
          runtimeState: undefined,
          unread: unread.has(conversation.sessionId),
          lifecycleEnabled: lifecycle?.enabled,
        }),
      }),
  }
}
