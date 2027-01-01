// A wait for a usage limit belongs to the AI that ran out. Once a fallback list moved the
// conversation, what waits for that limit goes to the new AI now.
import { agentMessages } from '@/lib/agent/db'
import { listPendingUserMessages, requeuePendingAtHead } from '@/lib/agent/pending-queue'
import { logError } from '@/lib/observability'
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

/** A cut reply as it was stored, with the notice under it. */
export type CutReply = { messageId: string; part: { id: string; message: string } }

/**
 * The notice under a cut reply was written before the conversation moved, and says the agent goes on
 * when the limit renews. It now goes on at once, on another AI, so the notice says that instead.
 */
export async function sayMovedOn(
  { messageId, part }: CutReply,
  turn: {
    userId: string
    actorUserId: string
    teamId: string
    sessionId: string
    locale: string
  },
  emit: (frame: Record<string, unknown>) => void,
): Promise<void> {
  const saved = await savedLanguage(turn.actorUserId).catch(() => null)
  const language = saved ?? turn.locale
  const waits = pushTemplate(language, 'limitContinueNotice')
  const moved = pushTemplate(language, 'limitMovedNotice')

  if (!part.message.includes(waits)) return
  emit({ ...part, message: part.message.replace(waits, moved), code: 'limit_moved' })
  try {
    const where = { sessionId: turn.sessionId, userId: turn.userId, messageId }
    // The stored words, not the ones just sent: storing may have hidden a secret in them.
    const stored = await agentMessages().findOne(where, { projection: { parts: 1 } })
    const kept = (stored?.parts as CutReply['part'][] | undefined)?.find(({ id }) => id === part.id)

    if (kept)
      await agentMessages().updateOne(
        { ...where, 'parts.id': part.id },
        {
          $set: {
            'parts.$.message': kept.message.replace(waits, moved),
            'parts.$.code': 'limit_moved',
          },
        },
      )
  } catch (error) {
    logError('mexerica.limit_continuation.notice_failed', error, { session_id: turn.sessionId })
  }
}
