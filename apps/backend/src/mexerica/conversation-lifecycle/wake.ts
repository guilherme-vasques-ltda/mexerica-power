import { agentConversations } from '@/lib/agent/db/shared'
import { logError } from '@/lib/observability'
import { classifyTurn } from '@/lib/push/turn-outcome'
import { clearAutomaticMembers, recordTaskRunAttention } from '@/mexerica/task-completion/attention'
import { recoverAutoArchiveForAttention } from '@/mexerica/task-completion/restore'

import { hasAnyLifecycle } from './lifecycle'

import type { ConversationWakeReason } from './contract'
import type { MemberLifecycleFields } from './lifecycle'

/** Tells a wake, and what the person was waiting for: their snooze woke early. */
export type WokeMark = { reason: ConversationWakeReason; at: Date }

/**
 * Best-effort: when the Bot needs the person (approval, question or a failed run),
 * every snooze and settled mark ends and whoever was snoozed learns why.
 */
export async function wakeConversationLifecycle(
  sessionId: string,
  reason: ConversationWakeReason,
  now = new Date(),
): Promise<void> {
  try {
    const conversation = await agentConversations().findOne(
      { sessionId },
      {
        projection: {
          archivedAt: 1,
          memberSettledAt: 1,
          memberSnoozedUntil: 1,
          memberSnoozeWoke: 1,
          taskCompletion: 1,
        },
      },
    )

    if (conversation?.archivedAt) await recoverAutoArchiveForAttention(sessionId, now)
    if (!conversation || !hasAnyLifecycle(conversation as MemberLifecycleFields)) return
    if (conversation.taskCompletion)
      await clearAutomaticMembers(conversation, conversation.taskCompletion)
    const snoozed = (conversation as MemberLifecycleFields).memberSnoozedUntil ?? {}
    const woke = Object.keys(snoozed)
    const set = Object.fromEntries(
      woke.map((userId) => [`memberSnoozeWoke.${userId}`, { reason, at: now } satisfies WokeMark]),
    )

    await agentConversations().updateOne(
      { sessionId },
      {
        $unset: { memberSettledAt: '', memberSnoozedUntil: '' },
        ...(woke.length ? { $set: set } : {}),
      },
    )
  } catch (err) {
    logError('mexerica.conversation_lifecycle.wake_failed', err, { session_id: sessionId })
  }
}

type Runnable = {
  sessionId: string
  frames: readonly string[]
  createdAt?: number
  abortController: { signal: { aborted: boolean } }
  awaitingAuthorization?: boolean
  awaitingDecision?: string
}

/** Reads a finished run's frames and wakes the conversation if it needs the person. */
export function wakeConversationForRun(run: Runnable): void {
  try {
    const outcome = classifyTurn({
      frames: run.frames,
      aborted: run.abortController.signal.aborted,
      awaitingAuthorization: run.awaitingAuthorization,
      awaitingDecision: run.awaitingDecision,
    })

    if (run.createdAt !== undefined)
      void recordTaskRunAttention(run.sessionId, run.createdAt, outcome?.kind !== 'finished')
    if (outcome?.kind === 'failed') void wakeConversationLifecycle(run.sessionId, 'failed')
    else if (outcome?.kind === 'approval') void wakeConversationLifecycle(run.sessionId, 'approval')
  } catch (err) {
    logError('mexerica.conversation_lifecycle.wake_failed', err, { session_id: run.sessionId })
  }
}
