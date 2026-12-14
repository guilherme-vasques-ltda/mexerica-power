import { agentConversations } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'

/**
 * Where a request said in a live call differs from one its owner typed. The server marks the
 * message when the relay sends it: that it was said, through which provider, and whether the
 * provider placed its words in time. No words, audio or personal data. The mark goes with the
 * message, in the queue and in the transcript, so it outlives the call, a restart and any wait;
 * nothing a client sends sets or clears it. It never gives authority: a turn any of whose inputs
 * carries it is a voice turn, and a voice turn never runs in Full Access. No provider proves who
 * spoke, so this holds for every one of them: `proven` only says the provider placed the words in
 * time, and nothing is allowed by it.
 */

export type VoiceOrigin = { provider: string; proven: boolean }

const MARK = 'voice'

export const saidByVoice = <T extends object>(metadata: T, origin: VoiceOrigin) => ({
  ...metadata,
  [MARK]: { provider: origin.provider, proven: origin.proven },
})

/** The mark on a message's metadata, read as stored: only a whole one counts. */
export function voiceOriginOf(metadata: unknown): VoiceOrigin | undefined {
  const mark = (metadata as Record<string, unknown> | null | undefined)?.[MARK] as
    Partial<VoiceOrigin> | undefined

  return typeof mark?.provider === 'string' && typeof mark.proven === 'boolean'
    ? { provider: mark.provider, proven: mark.proven }
    : undefined
}

type Marked = {
  parentSessionId?: string
  /** A turn prepared here had an input said in a live call, and its owner has not typed here since. */
  voiceTurn?: { proven: boolean }
  /** Opened by a turn that was a voice turn, or under one: kept until its owner types here. */
  voiceBorn?: true
  /** How many times a mark was written here. */
  voiceSeq?: number
}

const marks = { projection: { parentSessionId: 1, voiceTurn: 1, voiceBorn: 1 } }

/**
 * Whether this conversation, or any conversation above it up to the one its mode comes from, is on
 * a voice turn or was opened by one. Full Access never applies then, whatever the switch says.
 */
export async function voiceMarked(sessionId: string, source = sessionId): Promise<boolean> {
  const seen = new Set<string>()
  let at: string | undefined = sessionId

  // A read that fails is never "not marked": the error goes to the caller, which then allows nothing.
  while (at && !seen.has(at)) {
    seen.add(at)
    const doc: Marked | null = await agentConversations().findOne({ sessionId: at }, marks)

    if (doc?.voiceTurn || doc?.voiceBorn) return true
    at = at === source ? undefined : doc?.parentSessionId
  }

  return false
}

/**
 * A conversation just opened under another keeps, for good, that it was opened by a voice turn:
 * its parent ending that turn, or switching modes, changes nothing for it.
 */
export async function bornOfVoice(sessionId: string) {
  const doc: Marked | null = await agentConversations().findOne({ sessionId }, marks)

  if (doc?.parentSessionId) await bornUnder(doc.parentSessionId, sessionId)
}

/**
 * The mark a conversation is created with, in the same write as the rest of it: one opened under a
 * marked conversation, and a Bot a marked one makes. There is no moment at which it exists without
 * the mark, and when its origin cannot be read it is not created.
 */
export async function bornMark(opened: { parentSessionId?: string; bot?: { change: object } }) {
  const from = opened.parentSessionId ?? (opened.bot?.change as { sessionId?: unknown })?.sessionId

  return typeof from === 'string' && (await voiceMarked(from)) ? { voiceBorn: true as const } : {}
}

/**
 * What a marked conversation starts elsewhere is marked too, for good: a Bot it creates, and a
 * conversation that already existed and is handed its work. A mark that cannot be written stops it.
 */
export async function bornUnder(fromSessionId: string, sessionId: string): Promise<boolean> {
  if (!(await voiceMarked(fromSessionId))) return false
  const written = await agentConversations().updateOne(
    { sessionId },
    markedAgain({ voiceBorn: true }),
  )

  if (written.matchedCount !== 1)
    throw new AppError(409, 'voice_turn_unmarked', 'This request could not start; send it again')

  return true
}

/**
 * A mark being written, counted: whoever takes the marks away does it only for the count it read,
 * so a mark written meanwhile is never taken with them.
 */
export const markedAgain = (mark: Pick<Marked, 'voiceTurn'> | Pick<Marked, 'voiceBorn'>) => ({
  $set: mark,
  $inc: { voiceSeq: 1 },
})

/**
 * A delivery of work between two conversations, marked on its way when its sender is: the
 * conversation that receives it, and the message itself. The message keeps the mark while it waits
 * and into the turn that runs it, whatever happens to the conversation's own mark meanwhile.
 */
export async function passVoiceMark<T extends { source: Link; target: Link }>(delivery: T) {
  const marked = await bornUnder(delivery.source.sessionId, delivery.target.sessionId)

  return { ...delivery, voice: marked ? saidByVoice({}, DELEGATED) : {} }
}

/** Work a voice turn handed on: nobody said it, and it is held as if said. */
const DELEGATED: VoiceOrigin = { provider: 'delegated', proven: false }

type Link = { sessionId: string }
