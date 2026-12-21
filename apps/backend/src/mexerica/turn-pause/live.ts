// MEP-1574: the pause actions wired to the app's own Stop, turn queue and conversation access.
import { getReadableConversation } from '@/lib/agent/db'
import { listChannelAgents } from '@/lib/agent/db/channel-agents'
import { canReplyIn } from '@/lib/agent/devices/conversation-computer'
import { sessionReleased } from '@/lib/agent/session-released'
import { logError } from '@/lib/observability'

import { TURN_PAUSE_SENDER } from './actor'

import type { PauseActionDeps, ReassignCandidate } from './actions'
import type { StopOfPause } from './stop'
import type { TurnPause } from './store'
import type { AgentConversation } from '@/lib/agent/db'

async function readTarget(sessionId: string, actorId: string, teamId: string) {
  const target = await getReadableConversation(sessionId, actorId, teamId)

  return target && !target.archivedAt && (await canReplyIn(target, actorId)) ? target : null
}

/** The Bots of the group the paused turn answered that this person may see and act on. */
async function candidates(pause: TurnPause, actorId: string): Promise<ReassignCandidate[]> {
  if (!pause.channelId) return []
  const channel = await getReadableConversation(pause.channelId, actorId, pause.teamId)

  if (!channel || channel.kind !== 'channel' || channel.archivedAt) return []
  const found: ReassignCandidate[] = []

  for (const agent of await listChannelAgents({ ...channel, teamId: pause.teamId })) {
    if (agent.sessionId === pause.sessionId) continue
    if (await readTarget(agent.sessionId, actorId, pause.teamId))
      found.push({ sessionId: agent.sessionId, title: agent.title, avatar: agent.avatar })
  }

  return found
}

/** `stop` is the app's own Stop, handed in by the route that owns it. */
export const livePauseActions = (
  stop: (conversation: AgentConversation, who: StopOfPause) => Promise<unknown>,
): PauseActionDeps => ({
  now: () => new Date(),
  readTarget,
  candidates,
  released: (conversation) => {
    sessionReleased(conversation.userId, conversation.sessionId)
  },
  stop: async (conversation, actorUserId) => {
    await stop(conversation, { actorUserId, human: true, heldByPause: true })
  },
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
