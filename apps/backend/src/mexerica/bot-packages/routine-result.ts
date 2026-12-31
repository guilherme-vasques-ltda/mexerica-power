// What a routine with limited connections found, posted in its owner's private chat with the Agent.
// Its turn has no tool that posts, and the text it ends with stays in a record nobody opens.
import { postAsAgent } from '@/lib/agent/channel-chat'
import { getConversationBySessionId } from '@/lib/agent/db'
import { ownerBotChat } from '@/lib/agent/decision-channel-reply'
import { logError } from '@/lib/observability'

import type { PreviewAgentUpdate } from '@/lib/claude-code-preview/preview-agent-update'

export type RoutineTurn = {
  conversationId: string
  userId: string
  conversationOwnerUserId?: string
}

/** The text after the last call: what it says before one is a note of its own work. */
export function finalText() {
  let text = ''
  let called = false

  return {
    add(delta: string) {
      text = called ? delta : text + delta
      called = false
    },
    observe(update: PreviewAgentUpdate) {
      if (update.kind === 'tool' && update.status !== 'completed' && update.status !== 'failed')
        called = true
    },
    read: () => text.trim(),
  }
}

/** The routine already ran, so a chat that cannot take the post does not make it a failed run. */
export async function tellOwner(turn: RoutineTurn, text: string): Promise<void> {
  const { conversationId, userId, conversationOwnerUserId = userId } = turn

  try {
    const [agent, chat] = await Promise.all([
      getConversationBySessionId(conversationId),
      ownerBotChat(conversationId, conversationOwnerUserId),
    ])

    if (agent && chat) await postAsAgent(chat, agent, text)
  } catch (error) {
    logError('bot_packages.routine_result_failed', error, { session_id: conversationId })
  }
}
