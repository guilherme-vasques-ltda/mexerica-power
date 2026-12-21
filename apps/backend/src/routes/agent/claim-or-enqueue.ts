import {
  drainPendingUserMessages,
  enqueuePendingUserMessage,
  TRANSCRIPT_SOURCES,
} from '@/lib/agent/pending-messages'
import { hasQueuedTranscriptMessage } from '@/lib/agent/pending-queue'
import { activeRunForSession, claimAgentRunForSession } from '@/lib/agent/run-admission'
import { sessionReleased } from '@/lib/agent/session-released'
import { logEvent } from '@/lib/observability'
import { computerWaitBarrier } from '@/mexerica/computer-wait/barrier'
import { queueHeldByPause } from '@/mexerica/turn-pause/admission'

import type { PendingUserMessage } from '@/lib/agent/pending-messages'
import type { ClaimOrEnqueueArgs, ClaimOrEnqueueResult } from '@/lib/agent/turn-runner'

export type { ClaimOrEnqueueResult } from '@/lib/agent/turn-runner'

/**
 * Claims an idle session or hands a participant message to its live turn.
 * `carried` recovers messages when the previous turn ended during admission.
 */
export async function claimAgentRunOrEnqueue(
  args: ClaimOrEnqueueArgs,
): Promise<ClaimOrEnqueueResult> {
  // A transcript message never overtakes one already waiting in the queue.
  const fifo = (TRANSCRIPT_SOURCES as readonly string[]).includes(args.message.source)
  // A paused turn holds the session for the person's decision: a post waits in the queue, kept
  // and delivered once, however long that takes (MEP-1574).
  const barrier =
    (await computerWaitBarrier(args.userId, args.sessionId)) ||
    (await queueHeldByPause(args.sessionId))
  const claim =
    barrier || (fifo && (await hasQueuedTranscriptMessage(args.userId, args.sessionId)))
      ? null
      : await claimAgentRunForSession(args.userId, args.sessionId)

  if (claim) return { mode: 'run', release: claim, carried: [] }
  const queuedMessage: PendingUserMessage = {
    ...args.message,
    actorUserId: args.message.actorUserId ?? args.actorUserId ?? args.userId,
  }
  const queued = await enqueuePendingUserMessage(args.userId, args.sessionId, queuedMessage)

  if (!queued) return { mode: 'dropped' }

  // The turn may have finished between the failed claim and the enqueue; then
  // nothing would drain the queue until its TTL.
  const activeAfterEnqueue = await activeRunForSession(args.userId, args.sessionId)

  if (activeAfterEnqueue) {
    return {
      mode: 'queued',
      ...(activeAfterEnqueue.actorUserId
        ? { activeActorUserId: activeAfterEnqueue.actorUserId }
        : {}),
    }
  }
  // The queue starts its head; ours runs in arrival order. Nothing was let go.
  if (fifo || barrier) {
    sessionReleased(args.userId, args.sessionId, false)

    return { mode: 'queued' }
  }
  const recovered = await claimAgentRunForSession(args.userId, args.sessionId)

  if (!recovered) return { mode: 'queued' }
  if (
    await computerWaitBarrier(args.userId, args.sessionId).catch((error: unknown) => {
      recovered()
      throw error
    })
  ) {
    recovered()

    return { mode: 'queued' }
  }
  const carried = await drainPendingUserMessages(
    args.userId,
    args.sessionId,
    queuedMessage.actorUserId,
  )

  if (carried.length === 0) {
    // Another claimer drained first; nothing of ours is left to run.
    recovered()

    return { mode: 'queued' }
  }
  logEvent('info', 'agent.run.pending_messages_recovered', {
    user_id: args.userId,
    session_id: args.sessionId,
    recovered_count: carried.length,
  })

  return { mode: 'run', release: recovered, carried }
}
