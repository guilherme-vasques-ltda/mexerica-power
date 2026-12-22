// MEP-1574: the pause actions wired to the app's own Stop, turn queue and conversation access.
import { claimAgentRunForSession } from '@/lib/agent/run-admission'
import { requestAgentRunCancellation } from '@/lib/agent/run-store'
import { sessionReleased } from '@/lib/agent/session-released'
import { logError } from '@/lib/observability'

import { TURN_PAUSE_SENDER } from './actor'
import { readTarget, reassignCandidates } from './note-permission'

import type { PauseActionDeps } from './actions'
import type { StopOfPause } from './stop'
import type { TurnPause } from './store'
import type { AgentConversation } from '@/lib/agent/db'

/**
 * Cancel ends the paused turn and nothing else. Holding the session's claim, no other turn can
 * begin while the Stop reaches the runtime. When the session is busy, only the paused run itself is
 * asked to stop: whatever else runs there (a chat channel's turn) began after the pause.
 */
async function stopPausedTurn(
  conversation: AgentConversation,
  pause: TurnPause,
  stop: () => Promise<unknown>,
) {
  const { userId, sessionId } = conversation
  const release = await claimAgentRunForSession(userId, sessionId)

  if (!release) {
    await requestAgentRunCancellation(userId, pause.streamId)

    return
  }
  try {
    await stop()
  } finally {
    release()
  }
}

/** `stop` is the app's own Stop, handed in by the route that owns it. */
export const livePauseActions = (
  stop: (conversation: AgentConversation, who: StopOfPause) => Promise<unknown>,
): PauseActionDeps => ({
  now: () => new Date(),
  readTarget,
  candidates: reassignCandidates,
  released: (conversation) => {
    sessionReleased(conversation.userId, conversation.sessionId)
  },
  stop: (conversation, pause, actorUserId) =>
    stopPausedTurn(conversation, pause, () =>
      stop(conversation, { actorUserId, human: true, heldByPause: true }),
    ),
  startTurn: async (data, target, text) => {
    const [{ startConversationTurn }, { systemSender }] = await Promise.all([
      import('@/lib/agent/conversation-turn'),
      import('@/lib/agent/message-metadata'),
    ])
    // Only the claim is awaited: the turn itself runs on, and a failure of it is its own to report.
    const { run } = await startConversationTurn(
      data,
      target,
      text,
      'agent.resource',
      systemSender(TURN_PAUSE_SENDER, 'Mexerica'),
    )

    run.catch((error: unknown) => {
      logError('agent.turn_pause.turn_failed', error, { session_id: data.targetSessionId })
    })
  },
})
