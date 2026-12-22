// MEP-1739: a note that waited in the queue is read again as its turn starts, since the person may
// have written meanwhile, and a teammate may have lost their access.
import { agentMessages } from '@/lib/agent/db/shared'
import { getTeamMembership } from '@/lib/identity'
import { readTarget } from '@/mexerica/turn-pause/note-permission'

import { isEmptyReplyNote, openingOfNote } from './note'

import type { AgentConversation } from '@/lib/agent/db'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

async function stands(target: AgentConversation, note: PendingUserMessage): Promise<boolean> {
  const { sessionId, userId, teamId } = target
  const actor = note.actorUserId ?? userId

  if (target.archivedAt || !teamId) return false
  if (
    actor !== userId &&
    !((await getTeamMembership(actor, teamId)) && (await readTarget(sessionId, actor, teamId)))
  )
    return false
  const newest = await agentMessages().findOne(
    { sessionId, userId, role: 'user' },
    { sort: { index: -1 }, projection: { messageId: 1 } },
  )

  return newest?.messageId === note.id || newest?.messageId === openingOfNote(note.id)
}

/** The batch without the notes that no longer have an answer to ask for. */
export async function standingEmptyReplyNotes(
  target: AgentConversation,
  batch: PendingUserMessage[],
): Promise<PendingUserMessage[]> {
  if (!batch.some(isEmptyReplyNote)) return batch
  const kept: PendingUserMessage[] = []

  for (const message of batch)
    if (!isEmptyReplyNote(message) || (await stands(target, message))) kept.push(message)

  return kept
}
