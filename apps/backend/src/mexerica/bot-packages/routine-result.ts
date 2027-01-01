// What a routine with limited connections found, posted in its owner's private chat with the Agent.
// Its turn has no tool that posts, and the text it ends with stays in a record nobody opens.
import { randomUUID } from 'node:crypto'

import { postAsAgent } from '@/lib/agent/channel-chat'
import { getConversationBySessionId, upsertConversationShell } from '@/lib/agent/db'
import { addChannelAgent } from '@/lib/agent/db/channels'
import { ownerBotChats } from '@/lib/agent/decision-channel-reply'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { logError } from '@/lib/observability'

import type { AgentConversation } from '@/lib/agent/db'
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

/** The owner's chat the routine came from, else the one they used last, else a new one. */
async function chatWithOwner(agent: AgentConversation): Promise<string> {
  const { sessionId: botId, userId, teamId } = agent
  const chats = (await ownerBotChats(botId, userId)).map(({ sessionId }) => sessionId)

  if (chats.length > 1) {
    const routine = await agentTriggers().findOne(
      { userId, targetSessionId: botId, packageChatId: { $in: chats } },
      { projection: { packageChatId: 1 } },
    )

    if (routine?.packageChatId) return routine.packageChatId
  }
  if (chats[0]) return chats[0]
  const sessionId = randomUUID()

  await upsertConversationShell({
    sessionId,
    userId,
    teamId,
    title: '',
    firstMessage: '',
    kind: 'channel',
  })
  await addChannelAgent(sessionId, botId)

  return sessionId
}

/** The routine already ran, so a chat that cannot take the post does not make it a failed run. */
export async function tellOwner(turn: RoutineTurn, text: string): Promise<void> {
  const { conversationId, userId, conversationOwnerUserId = userId } = turn

  try {
    const agent = await getConversationBySessionId(conversationId)

    if (agent?.userId === conversationOwnerUserId)
      await postAsAgent(await chatWithOwner(agent), agent, text)
  } catch (error) {
    logError('bot_packages.routine_result_failed', error, { session_id: conversationId })
  }
}
