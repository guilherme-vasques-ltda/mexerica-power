// The transcript of a received audio or video, kept on the message itself as optional fields that
// an older server ignores. Written only here, by one update, sealed to the message.
import { ObjectId } from 'mongodb'

import { liveInbox, transcriptContext } from './inbox-life'
import {
  contactKey,
  cursorOf,
  inboxContacts,
  inboxMessages,
  open,
  TRANSCRIPT_STATES,
} from './inbox-docs'
import { sealSessionValue } from './session-crypto'

import type {
  MessageDoc,
  MessageMedia,
  MessageView,
  TranscriptField,
  TranscriptState,
} from './inbox-docs'
import type { SessionSealKeys } from './session-crypto'

export { TRANSCRIPT_STATES }
export type { MessageMedia, TranscriptField, TranscriptState } from './inbox-docs'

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

/** What a message shows of its media and transcript; nothing for a message without media. */
export function transcriptView(
  keys: SessionSealKeys,
  botId: string,
  contactId: ObjectId,
  doc: Pick<MessageDoc, 'waId' | 'media' | 'transcript'>,
): Pick<MessageView, 'media' | 'transcript'> {
  if (!doc.media) return {}
  const media = { type: doc.media.type, seconds: doc.media.seconds }
  const field = doc.transcript

  if (!field) return { media }
  const language = field.language ?? null

  if (field.state !== 'done') return { media, transcript: { state: field.state, language } }
  const text = openTranscript(keys, botId, contactId, doc.waId, field)

  // A text that no longer opens shows as failed, never as an empty transcript.
  return {
    media,
    transcript:
      text === null ? { state: 'failed', language: null } : { state: 'done', language, text },
  }
}

/** The most transcript text one page hands the bot; the rest comes with `next`. */
export const PAGE_TRANSCRIPT_CHARS = 60_000

/**
 * Cuts a page of messages, newest first, once its transcripts pass the budget; `next` then goes
 * on from the last message kept, so nothing is skipped. The first message always fits.
 */
export function fitTranscripts(page: { messages: MessageView[]; next: string | null }): {
  messages: MessageView[]
  next: string | null
} {
  let used = 0

  for (const [index, message] of page.messages.entries()) {
    used += message.transcript?.text?.length ?? 0
    if (index > 0 && used > PAGE_TRANSCRIPT_CHARS) {
      const last = page.messages[index - 1]!

      return {
        messages: page.messages.slice(0, index),
        next: cursorOf(new Date(last.at), new ObjectId(last.id)),
      }
    }
  }

  return page
}
