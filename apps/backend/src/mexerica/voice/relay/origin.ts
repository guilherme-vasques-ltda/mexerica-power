import { credentialSourceOf } from '@/lib/agent/db/credential-source'
import { agentConversations } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'
import { bergaVoiceStep } from '@/mexerica/berga/dispatch-store'
import { isBergaStep } from '@/mexerica/berga/step-key'

import { saidByVoice } from './voice-mark'

import type { VoiceOrigin } from './voice-mark'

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

export { saidByVoice, voiceOriginOf } from './voice-mark'
export type { VoiceOrigin } from './voice-mark'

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
  return (await markOf(sessionId, source)) === true
}

/** The mark as far as it can be told: undefined when the conversation itself is not there to read. */
async function markOf(sessionId: string, source: string): Promise<boolean | undefined> {
  const seen = new Set<string>()
  let at: string | undefined = sessionId

  // A read that fails is never "not marked": the error goes to the caller, which then allows nothing.
  while (at && !seen.has(at)) {
    seen.add(at)
    const doc: Marked | null = await agentConversations().findOne({ sessionId: at }, marks)

    if (!doc && at === sessionId) return undefined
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
 * marked conversation, a Bot a marked one makes, and a step of a request the Berga made while it
 * was held. There is no moment at which it exists without
 * the mark, and when its origin cannot be read it is not created.
 */
export async function bornMark(opened: {
  sessionId?: string
  parentSessionId?: string
  bot?: { change: object }
  delegation?: { requestId?: string }
}) {
  // A step of a request the Berga made while held: it is opened under the Bot that runs it, which
  // may be free, so it takes the mark from the request and not from the conversation above it.
  if (isBergaStep(opened.delegation?.requestId) && opened.sessionId)
    if (await bergaVoiceStep(opened.sessionId)) return { voiceBorn: true as const }
  const from = opened.parentSessionId ?? (opened.bot?.change as { sessionId?: unknown })?.sessionId

  return typeof from === 'string' && (await voiceMarked(from)) ? { voiceBorn: true as const } : {}
}

/**
 * What a marked conversation starts elsewhere is marked too, for good: a Bot it creates, and a
 * conversation that already existed and is handed its work. A mark that cannot be written stops it.
 */
export async function bornUnder(fromSessionId: string, sessionId: string): Promise<boolean> {
  if (!(await voiceMarked(fromSessionId))) return false
  await holdAsVoiceBorn(sessionId)

  return true
}

/** Marks a conversation as holding work a live call started. A mark that cannot be written stops it. */
export async function holdAsVoiceBorn(sessionId: string) {
  const written = await agentConversations().updateOne(
    { sessionId },
    markedAgain({ voiceBorn: true }),
  )

  if (written.matchedCount !== 1)
    throw new AppError(409, 'voice_turn_unmarked', 'This request could not start; send it again')
}

/**
 * The mark work done in a conversation carries from the moment it is recorded: a Task's report is
 * written while its Task is still held, and is delivered later, when the Task may no longer be.
 * What it was when the work was done is what counts.
 */
export async function workMark(sessionId: string) {
  return (await heldByVoice(sessionId)) ? delegatedMark() : {}
}

/**
 * Whether this conversation is held, itself or through the conversation its mode comes from. For
 * what decides whether something may act: a conversation that is not there to read (gone between
 * the start of a call and its check) is not "one with no mark", and counts as held.
 */
export async function heldByVoice(sessionId: string) {
  const source = (await credentialSourceOf(sessionId))?.sessionId ?? sessionId

  return (await markOf(sessionId, source)) !== false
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

  return { ...delivery, voice: marked ? delegatedMark() : {} }
}

/** Work a voice turn handed on: nobody said it, and it is held as if said. */
const DELEGATED: VoiceOrigin = { provider: 'delegated', proven: false }

/** The mark of a message that carries such work. */
export const delegatedMark = () => saidByVoice({}, DELEGATED)

type Link = { sessionId: string }
