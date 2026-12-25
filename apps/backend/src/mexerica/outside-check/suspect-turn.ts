// A conversation that read what looks like an order asks before acting until its owner writes to it
// again, or for 36 hours: the same place that holds back what a live call or a webhook started
// (lib/agent/auto-mode/store.ts). Another server taking the reply over, a turn nobody typed and the
// Bot a helper job reports to all stay held.
import { isBot } from '@/lib/agent/db/read-state'
import { noticeChannelId } from '@/lib/agent/db/channel-notes'
import { agentConversations } from '@/lib/agent/db/shared'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { db } from '@/lib/db'
import { logError } from '@/lib/observability'
import { personsOwnTurn } from '@/mexerica/turn-human'

type SuspectDoc = {
  /** The conversation that read it. */
  _id: string
  teamId: string
  /** The turn that read it; absent for one the runtime started by itself. */
  turnKey?: string
  /** Who asks before acting: the conversation, and those above it up to its Bot. */
  holds: string[]
  /** Whose owner writing again ends it: the same ones, also after one of them is let go. */
  endedBy: string[]
  /** The chats where that owner wrote to one of them since: its turn for that chat ends it. */
  wroteIn?: { sessionId: string; channelId: string }[]
  at: Date
  expiresAt: Date
}

/** A Bot nobody writes to is let go after this: past a daily job, so it does not end during one. */
export const HELD_MS = 36 * 60 * 60 * 1000
const MAX_DEPTH = 10
let indexed: Promise<unknown> | undefined

export const suspectTurns = () => db().collection<SuspectDoc>('mexerica_outside_suspect_turns')

const read = (sessionId: string) =>
  agentConversations().findOne(
    { sessionId },
    {
      projection: {
        teamId: 1,
        userId: 1,
        kind: 1,
        avatar: 1,
        parentSessionId: 1,
        'claudeCodePreviewContext.activeTurnKey': 1,
        'claudeCodePreviewContext.handedOffTurnKey': 1,
      },
    },
  )

type Conversation = Awaited<ReturnType<typeof read>>

/** The turn under way, also while another server finishes it. */
const turnOf = (conversation: Conversation) =>
  conversation?.claudeCodePreviewContext?.activeTurnKey ??
  conversation?.claudeCodePreviewContext?.handedOffTurnKey

/** The conversations a helper job answers to, ending at its Bot; none for a Bot. */
async function above(sessionId: string, conversation: Conversation): Promise<string[]> {
  const found: string[] = []
  let current = conversation

  while (current?.parentSessionId && !isBot(current) && found.length < MAX_DEPTH) {
    const next = current.parentSessionId
    const parent = await read(next)

    if (next === sessionId || found.includes(next)) break
    if (parent?.userId !== current.userId || parent.kind === 'channel') break
    found.push(next)
    current = parent
  }

  return found
}

export async function markSuspectTurn(sessionId: string, now = new Date()): Promise<void> {
  indexed ??= Promise.all([
    suspectTurns().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    suspectTurns().createIndex({ holds: 1 }),
    suspectTurns().createIndex({ endedBy: 1 }),
  ]).catch(() => {
    // Only for speed and for clearing old marks: it is held with or without them.
    indexed = undefined
  })
  await indexed
  const conversation = await read(sessionId)
  const turnKey = turnOf(conversation)
  // Not knowing who is above never leaves the conversation itself free.
  const holds = [sessionId, ...(await above(sessionId, conversation).catch(() => []))]

  await suspectTurns().replaceOne(
    { _id: sessionId },
    {
      teamId: conversation?.teamId ?? '',
      ...(turnKey ? { turnKey } : {}),
      holds,
      endedBy: holds,
      at: now,
      expiresAt: new Date(now.getTime() + HELD_MS),
    },
    { upsert: true },
  )
}

/** Whether any of these conversations is held by something suspicious it or a helper job read. */
export async function inSuspectTurn(...sessionIds: string[]): Promise<boolean> {
  const held = { holds: { $in: sessionIds }, expiresAt: { $gt: new Date() } }

  return (await suspectTurns().findOne(held)) !== null
}

type StartingTurn = Parameters<typeof personsOwnTurn>[0] & {
  sessionId: string
  userId: string
  actorUserId?: string
  resume?: unknown
}

type Incoming = { id: string; metadata?: unknown }

/**
 * The owner wrote to a Bot in a chat, from a signed-in app. The turn that answers the chat is not
 * the owner's own, so this is kept for when it starts: a reply still running goes on asking.
 */
export async function ownerWroteInChat(sessionId: string, channelId: string): Promise<void> {
  try {
    await suspectTurns().updateMany(
      { endedBy: sessionId },
      { $addToSet: { wroteIn: { sessionId, channelId } } },
    )
  } catch (error) {
    logError('outside_check.release_failed', error, { session_id: sessionId })
  }
}

/**
 * Lets go of a conversation when its owner writes to it from a signed-in app, there or in a chat. A
 * helper job goes with it once the reply that read it is over; until then, or when that cannot be
 * told, it keeps asking.
 */
export async function ownerWroteAgain(turn: StartingTurn, incoming: Incoming[]): Promise<void> {
  const { sessionId, userId, actorUserId = userId, resume } = turn

  if (resume || actorUserId !== userId) return
  const own = personsOwnTurn(
    turn,
    incoming.map((message) => message.id),
  )
  const channels = incoming.flatMap(({ metadata }) => {
    const channelId = noticeChannelId(parseMessageMetadata(metadata)?.sender.id)

    return channelId ? [channelId] : []
  })

  if (!own && channels.length === 0) return
  const ended = own
    ? { endedBy: sessionId }
    : { wroteIn: { $elemMatch: { sessionId, channelId: { $in: channels } } } }

  try {
    for (const mark of await suspectTurns().find(ended).toArray()) {
      const over =
        mark._id === sessionId ||
        (mark.turnKey !== undefined && turnOf(await read(mark._id)) !== mark.turnKey)
      // Matched on `at`, so a read that lands meanwhile stays.
      const same = { _id: mark._id, at: mark.at }

      if (over) await suspectTurns().deleteOne(same)
      else await suspectTurns().updateOne(same, { $pull: { holds: sessionId } })
    }
  } catch (error) {
    // Still held: the owner is asked once more than needed.
    logError('outside_check.release_failed', error, { session_id: sessionId })
  }
}
