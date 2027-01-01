// A wait for a usage limit belongs to the AI that ran out. Once a fallback list moved the
// conversation, what waits for that limit goes to the new AI now.
import { listPendingUserMessages, requeuePendingAtHead } from '@/lib/agent/pending-queue'
import { pushTemplate, savedLanguage } from '@/mexerica/push-copy'

import { handOver, isLimitNote } from './note'

import type { AgentConversation } from '@/lib/agent/db'

/** True when the note that goes on with a cut turn was handed to the new AI. */
export async function endUsageWait(conversation: AgentConversation): Promise<boolean> {
  const { userId, sessionId } = conversation
  let handed = false

  for (const waiting of await listPendingUserMessages(userId, sessionId)) {
    if (!waiting.usageHold) continue
    const { usageHold: _hold, retryAfter: _after, refusedAt: _refused, ...free } = waiting
    const note = isLimitNote(free.id)
    let next = free

    if (note) {
      const saved = await savedLanguage(free.actorUserId ?? userId).catch(() => null)
      const language = saved ?? conversation.metadata?.locale ?? 'en-US'

      next = handOver(free, pushTemplate(language, 'limitMovedAsk'))
    }
    await requeuePendingAtHead(userId, sessionId, [next], true)
    handed ||= note
  }

  return handed
}
