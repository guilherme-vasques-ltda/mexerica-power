// Mexerica (MEP-1574, slice 7): where a reads gate's waking message lands. The gate looks at the
// owner's private data, so it only works while the Trigger wakes a conversation that is the owner's
// alone: not a chat, not an outside channel, nobody invited and not open to the team.
import { generalAccessOf } from '@/lib/agent/db/access'
import { getConversationBySessionId } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'

type Destination = NonNullable<Awaited<ReturnType<typeof getConversationBySessionId>>>

export function isPrivateDestination(
  conversation: Destination | null | undefined,
  userId: string,
  teamId: string | undefined,
): boolean {
  return Boolean(
    conversation &&
    teamId &&
    conversation.userId === userId &&
    conversation.teamId === teamId &&
    !conversation.archivedAt &&
    !conversation.external &&
    !conversation.botTopicOf &&
    conversation.kind !== 'channel' &&
    !(conversation.participantIds?.length ?? 0) &&
    generalAccessOf(conversation) === 'none',
  )
}

export async function liveDestinationPrivate(
  userId: string,
  teamId: string | undefined,
  sessionId: string | undefined,
): Promise<boolean> {
  return (
    Boolean(sessionId) &&
    isPrivateDestination(await getConversationBySessionId(sessionId ?? ''), userId, teamId)
  )
}

export async function assertReadsDestinationPrivate(
  userId: string,
  teamId: string | undefined,
  sessionId: string | undefined,
): Promise<void> {
  if (!(await liveDestinationPrivate(userId, teamId, sessionId)))
    throw new AppError(
      403,
      'gate_reads_destination_shared',
      'A check by reads needs a conversation that only you can read',
    )
}
