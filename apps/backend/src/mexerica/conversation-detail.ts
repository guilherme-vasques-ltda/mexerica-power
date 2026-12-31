import { botRoleField } from './channels/role'
import { canMarkUnreadField } from './mark-unread/service'
import { chatRewindFields } from './rewind/chat'

import type { AgentConversation } from '@/lib/agent/db/shared'

/** What this viewer may do in the conversation they opened, beyond what its listing says. */
export async function viewerActionFields(
  conversation: AgentConversation,
  viewerId: string,
  signedIn: boolean,
) {
  return {
    ...(await canMarkUnreadField(conversation, viewerId)),
    ...(await chatRewindFields(conversation, viewerId)),
    ...(signedIn ? botRoleField(conversation, viewerId) : {}),
  }
}
