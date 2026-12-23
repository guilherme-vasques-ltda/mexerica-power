// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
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
import { heldOver } from '@/mexerica/queue-delivery/holds'
import { heldByPause, pauseGate } from '@/mexerica/turn-pause/admission'
import { liveWorkflowSteps } from '@/mexerica/workflows/withdraw'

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
  // While a turn is paused, only what the pause admits goes on, ahead of what it holds (MEP-1574).
  const gate = await pauseGate(args.sessionId)
  const barrier =
    (await computerWaitBarrier(args.userId, args.sessionId)) ||
    (gate !== null && !gate.admits(args.message))
  const claim =
    barrier || (fifo && !gate && (await hasQueuedTranscriptMessage(args.userId, args.sessionId)))
      ? null
      : await claimAgentRunForSession(args.userId, args.sessionId)

  if (claim) {
    // The turn that held the session until now may have ended in a pause.
    const held = await heldByPause(args.sessionId, args.message).catch((error: unknown) => {
      claim()
      throw error
    })

    if (!held) return { mode: 'run', release: claim, carried: [] }
    claim()
  }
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
  const paused = await pauseGate(args.sessionId).catch((error: unknown) => {
    recovered()
    throw error
  })
  const drained = await drainPendingUserMessages(
    args.userId,
    args.sessionId,
    queuedMessage.actorUserId,
    paused?.sources,
  )
  const carried = await liveWorkflowSteps(drained).catch((error: unknown) => {
    recovered()
    throw error
  })

  // Its sender follows this one, and hears about it if it does not run. A withdrawn step is over.
  heldOver(
    args.userId,
    args.sessionId,
    drained.filter((entry) => entry.id === args.message.id || !carried.includes(entry)),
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
