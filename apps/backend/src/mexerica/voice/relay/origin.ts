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
  /** The last turn prepared here had an input said in a live call. */
  voiceTurn?: { proven: boolean }
  /** Opened by a turn that was a voice turn, or under one: kept until its owner types here. */
  voiceBorn?: true
}

const marks = { projection: { parentSessionId: 1, voiceTurn: 1, voiceBorn: 1 } }

/**
 * Settles whether a conversation is on a voice turn, once a turn's inputs are known: the message
 * that started it and what joined from the queue. Kept on the conversation itself, not on the
 * turn's context nor on a run, so it holds through a resumed turn, a run another replica adopted
 * and work the runtime goes on with by itself, with no time limit. A turn with no said input
 * clears it; only a request its owner typed in the app clears what a voice turn opened. A voice
 * turn whose mark cannot be written does not start.
 */
export async function settleVoiceTurn(
  turn: { sessionId: string; resumed: boolean; typedByOwner: boolean },
  inputs: readonly { metadata?: unknown }[],
) {
  const said = inputs.flatMap((input) => voiceOriginOf(input.metadata) ?? [])
  const { sessionId } = turn

  if (said.length > 0) {
    const voiceTurn = { proven: said.every((origin) => origin.proven) }
    const written = await agentConversations().updateOne({ sessionId }, { $set: { voiceTurn } })

    if (written.matchedCount !== 1)
      throw new AppError(409, 'voice_turn_unmarked', 'This request could not start; send it again')
  } else if (!turn.resumed) {
    await agentConversations().updateOne(
      { sessionId, $or: [{ voiceTurn: { $exists: true } }, { voiceBorn: true }] },
      { $unset: { voiceTurn: '', ...(turn.typedByOwner ? { voiceBorn: '' } : {}) } },
    )
  }
}

/**
 * Whether this conversation, or any conversation above it up to the one its mode comes from, is on
 * a voice turn or was opened by one. Full Access never applies then, whatever the switch says.
 */
export async function voiceMarked(sessionId: string, source = sessionId): Promise<boolean> {
  const seen = new Set<string>()
  let at: string | undefined = sessionId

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

  if (doc?.parentSessionId && (await voiceMarked(doc.parentSessionId)))
    await agentConversations().updateOne({ sessionId }, { $set: { voiceBorn: true } })
}
