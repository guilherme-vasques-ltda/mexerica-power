// A job reporting to the chat that gave it the work, with nobody there to approve it.
import { generalAccessOf, isBot } from '@/lib/agent/db/access'
import { reportingSession } from '@/lib/agent/task-reports'

import { resolveWebhookTargets } from '../webhooks/subscriptions'

import type { AgentConversation } from '@/lib/agent/db'

/** Who reads a conversation besides its owner; null is the whole team. */
function otherReaders(conversation: AgentConversation): string[] | null {
  if (isBot(conversation) || conversation.botTopicOf) return []

  return generalAccessOf(conversation) === 'none' ? (conversation.participantIds ?? []) : null
}

/** Only when the report stays in the team and reaches nobody who could not read the job itself. */
export async function mayReportAlone(userId: string, sessionId: string): Promise<boolean> {
  const found = await reportingSession(userId, sessionId)

  if (!found?.parent) return false
  const from = otherReaders(found.child)
  const to = otherReaders(found.parent)
  const kept = !from || Boolean(to?.every((reader) => from.includes(reader)))

  return kept && !(await resolveWebhookTargets(sessionId, 'task.reported'))
}
