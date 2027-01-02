// OpenCode ends its turn at a refused command without a word, so the chat says why it did not run.
import { getConversationBySessionId } from '@/lib/agent/db'
import { agentMessages } from '@/lib/agent/db/shared'
import { logError } from '@/lib/observability'

/** Lazy so importing the permission bridge does not pull in the chats. */
const post = async (...args: Parameters<typeof import('@/lib/agent/channel-chat').postAsAgent>) =>
  (await import('@/lib/agent/channel-chat')).postAsAgent(...args)

/** Says it once in each chat this turn answers, whatever number of commands it tried. */
export async function tellTerminalClosed(
  agentSessionId: string,
  channelIds: readonly string[],
  text: string,
  postAsAgent: (...args: Parameters<typeof post>) => Promise<unknown> = post,
): Promise<void> {
  try {
    const bot = await getConversationBySessionId(agentSessionId)

    if (!bot) return
    for (const channelId of channelIds) {
      const newest = await agentMessages().findOne(
        { sessionId: channelId },
        { projection: { parts: 1, 'metadata.sender.id': 1 }, sort: { index: -1 } },
      )
      const said =
        (newest?.metadata as { sender?: { id?: string } } | undefined)?.sender?.id ===
          agentSessionId && JSON.stringify(newest?.parts).includes(JSON.stringify(text))

      if (!said) await postAsAgent(channelId, bot, text)
    }
  } catch (error) {
    logError('agent.shared_terminal.notice_failed', error, { session_id: agentSessionId })
  }
}
