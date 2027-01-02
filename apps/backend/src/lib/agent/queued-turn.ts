// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the origin's file (300 lines) plus the Mexerica pause gate */
// Starts a session's next turn from its queue, in arrival order.

import { wakeOfflineBox } from '@/lib/agent/devices/box-wake'
import { movedToFallback } from '@/lib/claude-code-preview/runtime-fallback'
import { conversationExecutionState } from '@/lib/claude-code-preview/session-execution-state'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { logEvent } from '@/lib/observability'
import { missingToolMessage } from '@/mexerica/computer-wait/agent-reachability'
import { recoverAbandonedComputerWait } from '@/mexerica/computer-wait/queries'
import { recoverQueuedComposerSends } from '@/mexerica/decision-cards/chat-reply'
import { isLateApprovalNotice, lateAnswerGaveUp } from '@/mexerica/decision-cards/store'
import { mayWaitForSlot, noteRefusedFires } from '@/mexerica/box-slot-wait/wait'
import { mayRecoverAbandoned, recoverAbandoned } from '@/mexerica/queue-delivery/deliver'
import { pauseGate } from '@/mexerica/turn-pause/admission'

import { reportUndelivered, runTurn } from './conversation-turn'
import { getConversationBySessionId } from './db'
import { canReplyIn } from './devices/conversation-computer'
import {
  listPendingUserMessages,
  queueHead,
  runnableQueueWithEpochs,
  takePendingUserMessages,
} from './pending-queue'
import {
  queuedTurnSettled,
  requeueTurnQueue,
  retryOnRedisOutage,
  retryQueuedTurn,
  sessionReleased,
  settleQueueEpochFailure,
  waitingOutRefusal,
} from './session-released'
import { openSignInRequest, releaseWhenAskLapses } from './sign-in-request'
import { mayStartLater, passesSoon, withinOfflineGrace } from './turn-offline'
import { turnRunner } from './turn-runner'

import type { AgentConversation } from './db'
import type { PendingUserMessage } from './pending-message-types'
import type { PauseGate } from '@/mexerica/turn-pause/admission'

/**
 * Whether this conversation may run its queue now; schedules a retry when it should wait.
 * A status read without an answer is `detached` here and `disconnected` for chat admission
 * (routes-chat-post.ts, admitQueueableChat). Keep those paths in step.
 */
async function ready(userId: string, sessionId: string, target: AgentConversation | null) {
  if (await turnRunner.hasActiveAgentRunForSession(userId, sessionId)) return false
  if (!target?.claudeCodePreview) return { detached: false }
  let missingTool = false
  const state = await conversationExecutionState(target, () => {
    missingTool = true
  })

  if (state.schemaVersion === 2 && !state.actions?.send) {
    retryQueuedTurn(userId, sessionId, 'runtime')

    return false
  }

  return { detached: state.state === 'disconnected', missingTool }
}

/** Someone removed from the conversation or the team since sending no longer speaks in it. */
async function stillSpeaksIn(
  target: AgentConversation,
  item: PendingUserMessage,
): Promise<boolean> {
  const actorUserId = item.actorUserId ?? target.userId
  const member =
    (actorUserId === target.userId && !isLateApprovalNotice(item)) ||
    (Boolean(target.teamId) && (await getTeamMembership(actorUserId, target.teamId ?? '')) !== null)

  return member && (await canReplyIn(target, actorUserId))
}

/**
 * Past the grace, a person's send moves to the fallback agent, as a new one would. Not one its
 * sender chose to hold for this computer, nor the answer to a card of this agent's.
 */
const movesToFallback = async (target: AgentConversation, item: PendingUserMessage) =>
  !item.computerWait &&
  !isLateApprovalNotice(item) &&
  (await stillSpeaksIn(target, item)) &&
  (await movedToFallback(target, item.actorUserId ?? target.userId))

/**
 * The runtime did not answer, so a turn started now would fail. Its head waits for the
 * runtime to reattach, as it does for an offline computer; after the same grace its
 * senders are told. `waiting` when the head was not taken from the queue (a person's send).
 */
async function holdForReattach(
  target: AgentConversation,
  head: PendingUserMessage[],
  missingTool = false,
  waiting = false,
  expectedEpoch?: number,
) {
  const [first, ...rest] = head

  if (!first) return
  const near = withinOfflineGrace(first)

  if (waiting && (await recoverAbandonedComputerWait(target, first)) !== 'none') {
    retryQueuedTurn(target.userId, target.sessionId)
  } else if (near || (waiting && (await movesToFallback(target, first)))) {
    // Moved, it gets that agent's grace.
    const offlineSince = near ? (first.offlineSince ?? new Date().toISOString()) : undefined

    await requeueTurnQueue(target.userId, target.sessionId, rest, first, {
      waiting,
      expectedEpoch,
      offlineSince,
    })
  } else {
    const told = waiting
      ? await takePendingUserMessages(target.userId, target.sessionId, head)
      : head

    if (told.length === 0) return
    const reason = missingTool
      ? missingToolMessage
      : 'The computer running this agent did not reconnect.'

    await reportUndelivered(
      { userId: target.userId, teamId: target.teamId, targetSessionId: target.sessionId },
      told,
      missingTool
        ? `was not sent. ${reason}`
        : 'was not sent: the computer running this agent did not reconnect.',
      new AppError(
        409,
        'runtime_offline',
        reason,
        missingTool ? { cause: 'agent_unreported' } : undefined,
      ),
    )
  }
}

/**
 * A send never waits for a Box: the queue does, while it resumes in the background. True
 * when the queue is to wait. A Box its team's plan will not start never comes back, so
 * what waits on it fails now, with the plan's reason, a head at a time: the retry that
 * follows meets the same refusal for whatever queued behind. What has nobody there to send it
 * again waits a while first, for another computer to free the plan (box-slot-wait).
 */
async function waitForBox(
  userId: string,
  sessionId: string,
  target: AgentConversation | null,
  queue: PendingUserMessage[],
): Promise<boolean> {
  if (queue.length === 0) return false
  try {
    const askedAt = new Date(Math.max(...queue.map((item) => Date.parse(item.receivedAt))))

    if (!(await wakeOfflineBox(target?.runtimeId, undefined, askedAt))) return false
  } catch (error) {
    if (
      !(error instanceof AppError) ||
      (error.code !== 'box_vcpu_limit' && error.code !== 'box_unavailable')
    )
      throw error
    const failing = queueHead(queue, userId).filter((item) => !mayWaitForSlot(error, item))

    if (failing.length > 0) {
      const refused = await takePendingUserMessages(userId, sessionId, failing)

      await reportUndelivered(
        { userId, teamId: target?.teamId, targetSessionId: sessionId },
        refused,
        `did not run: ${error.message}`,
        error,
      )
      if (target) await noteRefusedFires(error, target, refused)
    }
  }
  retryQueuedTurn(userId, sessionId, 'computer')

  return true
}

/** Whether an open ask to sign the agent in holds this head: only a person's send waits for one. */
function heldForSignIn(
  { userId, sessionId }: { userId: string; sessionId: string },
  target: AgentConversation | null,
  head: PendingUserMessage | undefined,
): boolean {
  const ask = head?.chat ? openSignInRequest(target) : null

  if (ask)
    releaseWhenAskLapses(`${userId}:${sessionId}`, ask, () => sessionReleased(userId, sessionId))

  return ask !== null
}

/**
 * Whether a pause or an open ask holds the whole queue, read before the session is claimed: a claim
 * that starts nothing is let go, and that release would start the queue again at once, for as long
 * as the hold lasts. It looks at the queue the turn would take from, not at all that is pending, so
 * a message that may run past the hold still does. False, for the claim to settle, when the queue
 * cannot be read or a stopped server left a message that only a claim puts back.
 */
async function heldBeforeClaim(
  userId: string,
  sessionId: string,
  target: AgentConversation | null,
  gate: PauseGate | null,
): Promise<boolean> {
  if (!gate && !openSignInRequest(target)) return false
  if (await mayRecoverAbandoned(userId, sessionId)) return false
  const { queue, epochs } = await runnableQueueWithEpochs(userId, sessionId)

  if (epochs === null) return false
  const [head] = queueHead(gate ? queue.filter(gate.admits) : queue, userId)

  return head ? heldForSignIn({ userId, sessionId }, target, head) : gate !== null
}

/**
 * Starts the next turn from the session queue. Called whenever the session is released, so
 * whatever arrived first, a person's message or an agent's, runs next, and a message accepted
 * for a turn that ended without reading it does not wait for one that may never come.
 */
export async function startQueuedTurn(
  userId: string,
  sessionId: string,
  released = false,
): Promise<void> {
  const pending = await listPendingUserMessages(userId, sessionId)
  const target = await getConversationBySessionId(sessionId)

  await recoverQueuedComposerSends(target, pending)
  // A paused turn keeps its queue for the person to decide, but for what it admits (MEP-1574).
  const gate = await pauseGate(sessionId, target)
  const waiting = queueHead(gate ? pending.filter(gate.admits) : pending, userId)

  if (waitingOutRefusal(waiting[0], released) || (gate && !waiting.length)) return
  if (await heldBeforeClaim(userId, sessionId, target, gate)) return
  const runtime = await ready(userId, sessionId, target)

  if (!runtime) return
  const release = await turnRunner.claimAgentRunForSession(userId, sessionId)

  if (!release) {
    await retryOnRedisOutage(userId, sessionId)

    return
  }
  let handedOff = false

  try {
    await recoverAbandoned(userId, sessionId)
    const { queue, epochs, blocked } = await runnableQueueWithEpochs(userId, sessionId)

    if (epochs === null) {
      await settleQueueEpochFailure(userId, sessionId, pending)

      return
    }
    // Read again: the turn that held the session until now may have ended in a pause.
    const paused = await pauseGate(sessionId, target)
    const next = queueHead(paused ? queue.filter(paused.admits) : queue, userId)

    if (paused && !next.length) return

    // A refused turn lets go of its run before it puts its messages back, so the head seen above
    // may have been the message behind them.
    if (waitingOutRefusal(next[0], released)) return

    // The queue may have changed since heldBeforeClaim read it.
    if (heldForSignIn({ userId, sessionId }, target, next[0])) return
    if (!(await waitForBox(userId, sessionId, target, queue))) {
      const send = next[0]?.chat ? { ...next[0], chat: next[0].chat } : undefined
      const epoch = send && epochs ? (epochs.get(send.id) ?? 0) : undefined

      if (send && target?.teamId) {
        if (runtime.detached)
          await holdForReattach(target, [send], runtime.missingTool, true, epoch)
        else handedOff = await launchChat(target, send, release, epoch)
      } else {
        const head = await takePendingUserMessages(userId, sessionId, next, 'forTurn')
        const first = head[0]

        if (!first && blocked) retryQueuedTurn(userId, sessionId, 'computer')
        else if (!first) queuedTurnSettled(userId, sessionId)
        else if (!target?.teamId) {
          logEvent('warn', 'agent.pending_messages.queued_turn_dropped', {
            user_id: userId,
            session_id: sessionId,
            message_ids: head.map((message) => message.id),
          })
          await reportUndelivered(
            { userId, targetSessionId: sessionId },
            head,
            'did not run: the thread no longer exists.',
          )
        } else if (runtime.detached) await holdForReattach(target, head, runtime.missingTool)
        else {
          queuedTurnSettled(userId, sessionId)
          await runTurn(
            {
              userId,
              teamId: target.teamId,
              targetSessionId: sessionId,
              locale: target.metadata?.locale,
            },
            target,
            first.source,
            head,
          )
        }
      }
    }
  } finally {
    if (!handedOff) release()
  }
}

/** True once the turn holds the claim; a failure before that puts the message back. */
async function launchChat(
  target: AgentConversation,
  item: Parameters<typeof turnRunner.launchQueuedChatTurn>[1],
  release: () => void,
  expectedEpoch?: number,
): Promise<boolean> {
  const fields = { user_id: target.userId, session_id: target.sessionId, message_id: item.id }
  const scope = { userId: target.userId, teamId: target.teamId, targetSessionId: target.sessionId }
  const { userId, sessionId, teamId } = target

  if (
    isLateApprovalNotice(item) &&
    (await lateAnswerGaveUp({ userId, sessionId, teamId }, item.id))
  ) {
    logEvent('info', 'agent.pending_messages.queued_dropped', { ...fields, reason: 'gave_up' })
    await takePendingUserMessages(userId, sessionId, [item])

    return false
  }

  if (!(await stillSpeaksIn(target, item))) {
    logEvent('warn', 'agent.pending_messages.queued_dropped', { ...fields, reason: 'no_access' })
    if (!(await takePendingUserMessages(target.userId, target.sessionId, [item])).length)
      return false
    await reportUndelivered(
      scope,
      [item],
      'was not sent: its sender can no longer reply in this conversation or use its computer.',
    )

    return false
  }
  try {
    await turnRunner.launchQueuedChatTurn(target, item, release)
    queuedTurnSettled(target.userId, target.sessionId)

    return true
  } catch (error) {
    logEvent('error', 'agent.pending_messages.queued_launch_failed', {
      ...fields,
      error: error instanceof Error ? error.message : String(error),
    })
    const failing = passesSoon(error)
    const code = error instanceof AppError ? error.code : undefined

    const near = failing && withinOfflineGrace(item)

    if (failing ? near || (await movesToFallback(target, item)) : mayStartLater(error)) {
      // Only an unbroken run of such tries counts toward the grace; moved, it gets a new one.
      const offlineSince = near ? (item.offlineSince ?? new Date().toISOString()) : undefined

      await requeueTurnQueue(target.userId, target.sessionId, [], item, {
        waiting: true,
        expectedEpoch,
        offlineSince,
      })
    } else if (code === 'computer_wait_conflict_pending')
      retryQueuedTurn(target.userId, target.sessionId)
    else if ((await takePendingUserMessages(target.userId, target.sessionId, [item])).length) {
      const reason =
        error instanceof AppError && error.status < 500
          ? error.message
          : 'the server could not start it. Send it again.'

      // Only a 4xx AppError's message is written for people; any other stays in the log above.
      await reportUndelivered(scope, [item], `was not sent: ${reason}`)
    } else if (code === 'computer_wait_closed') retryQueuedTurn(target.userId, target.sessionId)

    return false
  }
}
