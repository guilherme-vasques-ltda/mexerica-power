// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { setTimeout as sleep } from 'node:timers/promises'

import { markConversationStopped } from '@/lib/agent/db'
import { getLocalActiveAgentRun } from '@/lib/agent/run-admission'
import { getActiveAgentRunForSession, requestAgentRunCancellation } from '@/lib/agent/run-store'
import { sessionReleased } from '@/lib/agent/session-released'
import { sessionStopped } from '@/lib/agent/session-stopped'
import { revokeStandingAccessForActor } from '@/lib/claude-code-preview/computer-access-control'
import { abandonPendingPreviewWaits } from '@/lib/claude-code-preview/decision-waiter'
import { agentHostAway } from '@/lib/claude-code-preview/openab-acp-connect'
import { cancelConversationRuntime } from '@/lib/claude-code-preview/session-execution-state'
import { leaveMeetingByBotId } from '@/lib/meetings/leave'
import { logError } from '@/lib/observability'
import { cancelBotTopicRelays } from '@/mexerica/bot-topics/relay'
import { cancelApprovalWaits } from '@/mexerica/decision-cards/store'
import { stopSkybergaSteps } from '@/mexerica/skyberga/steps-stop'
import { arbitrateStopWithPause } from '@/mexerica/turn-pause/stop'

import type { StopOfPause } from '@/mexerica/turn-pause/stop'

import { agentRunKey, agentRuns } from './run-registry'

import type { AgentRun } from './types'
import type { AgentConversation } from '@/lib/agent/db'

/**
 * Deliver a cancellation request to a locally owned run without declaring it
 * finished. The producer/runtime remains responsible for appending terminal
 * frames and releasing the run's ownership after it has actually stopped.
 */
export function signalAgentRunCancellation(run: AgentRun): boolean {
  if (run.done) return false
  run.abortController.abort()

  return true
}

/**
 * Asks the turn holding a session to stop, on whichever replica runs it. A
 * runtime-started turn holds no claim, so nothing waits behind it.
 */
export async function cancelSessionRun(userId: string, sessionId: string): Promise<boolean> {
  const local = getLocalActiveAgentRun(userId, sessionId, { claimsOnly: true })
  const run = local && agentRuns.get(agentRunKey(userId, local.streamId))

  if (run) return signalAgentRunCancellation(run)
  const shared = await getActiveAgentRunForSession(userId, sessionId)

  return Boolean(
    shared && !shared.runtimeOwned && (await requestAgentRunCancellation(userId, shared.streamId)),
  )
}

// A slow database never holds a Stop for longer than this.
const APPROVALS_WAIT_MS = 500

/**
 * A conversation's Stop. It ends what a waiting message is behind: the
 * runtime's turn, and a run the backend still holds for the session, which a
 * dropped runtime connection can leave without the other. Then the queue goes.
 * A runtime that does not answer cannot be reached by anyone, so its turn
 * ends here: nothing stays parked on its cards.
 */
export async function stopConversationTurn(
  conversation: AgentConversation,
  options: { yieldToPause?: boolean } & StopOfPause = {},
): Promise<'requested' | 'runtime_unreachable' | 'pause_settled'> {
  const { userId, sessionId } = conversation

  // A paused turn has nothing left to stop, so Stop is its Cancel (MEP-1574). When someone else
  // took the pause first, their effect stands and this Stop has none.
  const pause = await arbitrateStopWithPause(conversation, options)

  if (pause.outcome === 'lost' && options.yieldToPause) return 'pause_settled'

  // First of all, for a turn that ends by itself just now: a message queued behind it keeps the
  // time of its next try.
  sessionStopped(userId, sessionId)

  // The call's next sentence would start the turn again, so its bot leaves.
  // Not awaited: Stop never waits on Recall.
  if (conversation.meeting)
    void leaveMeetingByBotId(conversation.meeting.botId).catch((error: unknown) => {
      logError('meeting.leave_failed', error, { session_id: sessionId })
    })
  // Stop also cuts the computer access the turn holds (MEP-393). Once the turn is told to stop, the
  // next queued message can start, so its approvals go before that; the computers are not waited on.
  const approvalsEnded = new Promise<void>((resolve) => {
    void revokeStandingAccessForActor(userId, userId, conversation.teamId, sessionId, resolve)
  })

  // The steps Skyberga is doing on the computer stop with it (MEP-1923); never waited on.
  void stopSkybergaSteps(
    conversation,
    undefined,
    conversation.claudeCodePreviewContext?.activeTurnKey,
  )

  await Promise.race([approvalsEnded, sleep(APPROVALS_WAIT_MS, undefined, { ref: false })])
  // Recorded before anything is asked to stop, so a message taken back from the runtime later stays
  // unsent. A write that fails never holds the Stop back.
  await Promise.race([
    markConversationStopped(userId, sessionId).catch((error: unknown) => {
      logError('agent.stop.record_failed', error, { session_id: sessionId })
    }),
    sleep(APPROVALS_WAIT_MS, undefined, { ref: false }),
  ])
  const runStopped = await cancelSessionRun(userId, sessionId)

  if (conversation.botTopicOf)
    await Promise.all([
      cancelBotTopicRelays(conversation).catch((error: unknown) =>
        logError('agent.bot_topic.cancel_relays_failed', error),
      ),
      import('@/mexerica/bot-topics/decisions')
        .then(({ withdrawTopicDecisions }) => withdrawTopicDecisions(conversation))
        .catch((error: unknown) => logError('agent.bot_topic.withdraw_decisions_failed', error)),
    ])

  if (
    conversation.approvalCards?.some(
      (card) => card.status === 'waiting' || card.status === 'timed_out',
    )
  )
    await cancelApprovalWaits({ userId, sessionId, teamId: conversation.teamId }).catch(
      (error: unknown) =>
        logError('agent.decision_cards.cancel_failed', error, { session_id: sessionId }),
    )

  try {
    await cancelConversationRuntime(conversation)

    return 'requested'
  } catch (error) {
    if (agentHostAway(error)) {
      await abandonPendingPreviewWaits({ userId, sessionId, reason: 'turn_cancelled' }).catch(
        () => {},
      )

      return 'runtime_unreachable'
    }
    if (!runStopped) throw error

    return 'requested'
  } finally {
    await pause.done()
    void approvalsEnded.then(() => {
      sessionReleased(userId, sessionId)
    })
  }
}
