// Workflows (MEP-1627): who reads the conversation a repair runs in. Its Bot is told the automation's
// name and why it stopped, which belong to the automation's owner alone.
import { generalAccessOf, isBot } from '@/lib/agent/db/access'
import { agentConversations } from '@/lib/agent/db/shared'
import { externalLinks } from '@/mexerica/internal-audience'

type Place = { teamId: string; userId: string; sessionId: string }

/** Nobody else reads it in the app, and nothing in it goes to an outside channel. */
export async function onlyOwnerReads({ teamId, userId, sessionId }: Place): Promise<boolean> {
  const room = await agentConversations().findOne({ sessionId, teamId, userId })

  if (!room || room.external || room.webhookId || room.kind === 'channel') return false
  const ownersAlone = isBot(room) || room.botTopicOf !== undefined
  const unshared = generalAccessOf(room) === 'none' && !room.participantIds?.length

  if (!ownersAlone && !unshared) return false

  return !(await externalLinks([sessionId])).has(sessionId)
}
