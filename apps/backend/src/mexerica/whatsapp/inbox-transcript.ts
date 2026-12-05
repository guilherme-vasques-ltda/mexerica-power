// The transcript of a received audio or video, kept on the message itself as optional fields that
// an older server ignores. Written only here, by one update, sealed to the message.
import { liveInbox, transcriptContext } from './inbox-life'
import { contactKey, inboxContacts, inboxMessages, open } from './inbox-docs'
import { sealSessionValue } from './session-crypto'

import type { SealedValue, SessionSealKeys } from './session-crypto'
import type { ObjectId } from 'mongodb'

export const TRANSCRIPT_STATES = ['pending', 'done', 'too_long', 'failed', 'off'] as const
export type TranscriptState = (typeof TRANSCRIPT_STATES)[number]

/** The media of a message, without its bytes: what the bot is told even with no transcript. */
export type MessageMedia = { type: 'audio' | 'video'; seconds: number }

/** Stored beside `sealed`; the text opens only as the transcript of this very message. */
export type TranscriptField = {
  state: TranscriptState
  language?: string
  sealed?: SealedValue
  /** The claim of the queue record that wrote it; a worker with an older claim cannot overwrite. */
  fence?: number
  at: Date
}

/** A received message, found again by its chat and id in the bot's live inbox. */
export type TranscriptTarget = {
  botId: string
  inboxId: ObjectId
  contactId: ObjectId
  waId: string
  /** Whether the owner marked the contact in the inbox. */
  marked: boolean
}

export { transcriptContext }

/** The received message of this chat and id, or null when it is gone or was never stored. */
export async function findTranscriptTarget(
  keys: SessionSealKeys,
  botId: string,
  chat: string,
  waId: string,
): Promise<TranscriptTarget | null> {
  const inbox = await liveInbox(keys, botId, false)

  if (!inbox) return null
  const contact = await inboxContacts().findOne(
    { inboxId: inbox.id, key: contactKey(inbox.key, chat) },
    { projection: { _id: 1, marked: 1 } },
  )

  if (!contact) return null
  const message = await inboxMessages().findOne(
    { inboxId: inbox.id, contactId: contact._id, fromMe: false, waId },
    { projection: { _id: 1 } },
  )

  return message
    ? { botId, inboxId: inbox.id, contactId: contact._id, waId, marked: contact.marked }
    : null
}

/**
 * Sets the media and the transcript of one received message. A message deleted meanwhile is not
 * brought back: the update matches nothing. The text is sealed before it is written. With
 * `onlyIfAbsent`, a message that already has a transcript keeps it; with `fence`, one written
 * under a higher fence keeps it.
 */
export async function writeTranscript(
  keys: SessionSealKeys,
  target: TranscriptTarget,
  media: MessageMedia,
  transcript: { state: TranscriptState; language?: string | null; text?: string },
  now: Date,
  options: { onlyIfAbsent?: boolean; fence?: number } = {},
): Promise<boolean> {
  const field: TranscriptField = {
    state: transcript.state,
    ...(transcript.language ? { language: transcript.language } : {}),
    ...(transcript.text !== undefined
      ? {
          sealed: sealSessionValue(
            keys,
            transcriptContext(target.botId, target.contactId, target.waId),
            JSON.stringify({ text: transcript.text }),
          ),
        }
      : {}),
    ...(options.fence === undefined ? {} : { fence: options.fence }),
    at: now,
  }
  const { matchedCount } = await inboxMessages().updateOne(
    {
      inboxId: target.inboxId,
      botId: target.botId,
      contactId: target.contactId,
      fromMe: false,
      waId: target.waId,
      ...(options.onlyIfAbsent ? { transcript: { $exists: false } } : {}),
      ...(options.fence === undefined
        ? {}
        : {
            $or: [
              { 'transcript.fence': { $exists: false } },
              { 'transcript.fence': { $lte: options.fence } },
            ],
          }),
    },
    { $set: { media, transcript: field } },
  )

  return matchedCount > 0
}

/** The transcript text of a stored message, or null when it has none or does not open. */
export function openTranscript(
  keys: SessionSealKeys,
  botId: string,
  contactId: ObjectId,
  waId: string,
  field: TranscriptField | undefined,
): string | null {
  return (
    open<{ text?: string }>(keys, transcriptContext(botId, contactId, waId), field?.sealed ?? null)
      ?.text ?? null
  )
}
