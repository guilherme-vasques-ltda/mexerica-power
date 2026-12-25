import { conversationRole } from '@/mexerica/agent-prompt/roles'
import { isBerga } from '@/mexerica/berga/marker'
import { bergaInstructions, privateBotConsultNote } from '@/mexerica/berga/prompt'
import { coordinatorRole } from '@/mexerica/berga/role'
import { isSkybergaChat } from '@/mexerica/skyberga/chat-marker'
import { skybergaChatRole } from '@/mexerica/skyberga/chat-prompt'

import type { getConversationBySessionId } from '@/lib/agent/db'

type Conversation = Awaited<ReturnType<typeof getConversationBySessionId>>

/** BERGA's fixed role, or a Bot's or Task's role and a private Bot's hand-off note; read from code, never stored. */
export function mexericaRole(
  conversation: Conversation,
  teamId: string,
  userId: string | null | undefined,
): string {
  if (isBerga(conversation)) return `\n\n${bergaInstructions()}`
  if (isSkybergaChat(conversation)) return `\n\n${skybergaChatRole()}`
  const role = conversationRole(conversation)

  if (
    userId &&
    !conversation?.public &&
    coordinatorRole(conversation, { teamId, userId }) === 'specialist'
  )
    return `${role}\n\n${privateBotConsultNote()}`

  return role
}
