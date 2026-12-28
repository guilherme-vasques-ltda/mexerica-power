// Mexerica (MEP-1574, slice 7): where a reads gate's waking message lands. The gate looks at the
// owner's private data, so it only works while the Trigger wakes a conversation that is the owner's
// alone: not a chat, not an outside channel or a bridge linked to it, nobody invited and not open
// to the team.
import { config } from '@/config'
import { generalAccessOf } from '@/lib/agent/db/access'
import { getConversationBySessionId } from '@/lib/agent/db'
import { projectBotOfSession } from '@/mexerica/projects/bot-wall'
import { AppError } from '@/lib/errors'
import { externalLinks, internal, privateAppTask } from '@/mexerica/internal-audience'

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

export async function privatePeopleDestination(userId: string, teamId: string, sessionId?: string) {
  return Boolean(
    config.mexericaGateReads.peopleDates &&
    sessionId &&
    (await liveDestinationPrivate(userId, teamId, sessionId)) &&
    (await liveOwnerReadsAlone(userId, teamId, sessionId)) &&
    !(await projectBotOfSession(sessionId)),
  )
}

/** The conversation is the owner's private app Task and no outside channel or bridge is linked to it. */
export async function liveDestinationPrivate(
  userId: string,
  teamId: string | undefined,
  sessionId: string | undefined,
): Promise<boolean> {
  if (!sessionId || !teamId) return false
  const conversation = await getConversationBySessionId(sessionId)

  if (!isPrivateDestination(conversation, userId, teamId)) return false

  // A failed read of the links is not permission.
  const links = await externalLinks([sessionId]).catch(() => null)

  return Boolean(
    conversation && links && privateAppTask(conversation, { userId, teamId, sessionId }, links),
  )
}

/**
 * Whether nobody but the owner can read what is written there, a Bot's own chat included: wider than
 * the rule for reads, which only accepts an app Task.
 */
export async function liveOwnerReadsAlone(
  userId: string,
  teamId: string,
  sessionId: string,
): Promise<boolean> {
  const conversation = await getConversationBySessionId(sessionId)

  if (!conversation || !isPrivateDestination(conversation, userId, teamId)) return false
  if (
    conversation.parentSessionId ||
    conversation.delegation ||
    conversation.originChannelIds?.length
  )
    return false
  const links = await externalLinks([sessionId]).catch(() => null)

  return Boolean(links && internal(conversation, teamId, links))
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
