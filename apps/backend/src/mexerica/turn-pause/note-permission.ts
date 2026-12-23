// MEP-1574: who may move a paused turn on, asked when the button is pressed and again when its note
// leaves the queue, since access can end while the note waits.
import { getReadableConversation } from '@/lib/agent/db'
import { listChannelAgents } from '@/lib/agent/db/channel-agents'
import { canReplyIn } from '@/lib/agent/devices/conversation-computer'
import { getTeamMembership } from '@/lib/identity'
import { logEvent } from '@/lib/observability'

import { isPauseNote, pauseOfNote } from './actor'
import { findTurnPause } from './store'

import type { ReassignCandidate } from './actions'
import type { TurnPause } from './store'
import type { AgentConversation } from '@/lib/agent/db'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

/** The conversation as this person may see and act on it, or null. */
export async function readTarget(sessionId: string, actorId: string, teamId: string) {
  const target = await getReadableConversation(sessionId, actorId, teamId)

  return target && !target.archivedAt && (await canReplyIn(target, actorId)) ? target : null
}

/** The Bots of the group the paused turn answered that this person may see and act on. */
export async function reassignCandidates(
  pause: TurnPause,
  actorId: string,
): Promise<ReassignCandidate[]> {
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

async function noteStands(target: AgentConversation, note: PendingUserMessage): Promise<boolean> {
  const { actorUserId } = note
  const { teamId, sessionId } = target
  const decided = pauseOfNote(note.id)

  if (!actorUserId || !teamId || !decided) return false
  if (!(await getTeamMembership(actorUserId, teamId))) return false
  if (!(await readTarget(sessionId, actorUserId, teamId))) return false
  if (decided.kind === 'continue') return true
  const pause = await findTurnPause(decided.pauseId)

  return Boolean(
    pause &&
    (await reassignCandidates(pause, actorUserId)).some(
      (candidate) => candidate.sessionId === sessionId,
    ),
  )
}

/** The batch without the pause notes whose author may no longer decide here. */
export async function standingPauseNotes(
  target: AgentConversation,
  batch: PendingUserMessage[],
): Promise<PendingUserMessage[]> {
  const kept: PendingUserMessage[] = []

  for (const message of batch) {
    if (!isPauseNote(message) || (await noteStands(target, message))) kept.push(message)
    else
      logEvent('warn', 'agent.turn_pause.note_dropped', {
        session_id: target.sessionId,
        user_id: message.actorUserId,
        message_id: message.id,
        reason: 'no_access',
      })
  }

  return kept
}
