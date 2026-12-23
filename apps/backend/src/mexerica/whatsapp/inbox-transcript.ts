// The transcript of a received audio or video, kept on the message itself as optional fields that
// an older server ignores. Written only here, by one update, sealed to the message.
import { liveInbox, transcriptContext } from './inbox-life'
import { contactKey, cursorOf, inboxContacts, inboxMessages, open, PAGE_LIMIT } from './inbox-docs'
import { sealSessionValue } from './session-crypto'
import { TRANSCRIPT_STATES } from './transcript-field'

import type { Cursor, MessageDoc } from './inbox-docs'
import type { MessageView } from './inbox-views'
import type { SessionSealKeys } from './session-crypto'
import type { MessageMedia, TranscriptField, TranscriptState } from './transcript-field'
import type { ObjectId } from 'mongodb'

export { TRANSCRIPT_STATES }
export type { MessageMedia, TranscriptField, TranscriptState } from './transcript-field'

/** A received message, found again by its chat and id in the bot's live inbox. */
export type TranscriptTarget = {
  botId: string
  inboxId: ObjectId
  contactId: ObjectId
  waId: string
  /** Whether the owner marked the contact in the inbox. */
  marked: boolean
  /** The message's own id, as the app sees it. */
  messageId?: ObjectId
  /** Host mode: the chat's notice key, which names it on the bot's computer. */
  chatKey?: string
}

/** `since`: when the transcript was asked for. */
type WriteOptions = { onlyIfAbsent?: boolean; fence?: number; since?: Date }

/** Sets a message's media and transcript wherever this mode keeps the text. */
export type WriteTranscript = (
  target: TranscriptTarget,
  media: MessageMedia,
  transcript: { state: TranscriptState; language?: string | null; text?: string },
  options?: WriteOptions,
) => Promise<boolean>

export { transcriptContext }

/** The received message of this chat and id, or null when it is gone or was never stored. */
export async function findTranscriptTarget(
  keys: SessionSealKeys,
  botId: string,
  chat: string,
  waId: string,
): Promise<TranscriptTarget | null> {
  const inbox = await liveInbox(keys, botId, false)

  return inbox && targetIn(inbox.id, botId, contactKey(inbox.key, chat), waId)
}

/** The received message of the contact with this key in one inbox, or null when it is gone. */
export async function targetIn(
  inboxId: ObjectId,
  botId: string,
  key: string,
  waId: string,
): Promise<TranscriptTarget | null> {
  const contact = await inboxContacts().findOne(
    { inboxId, key },
    { projection: { _id: 1, marked: 1 } },
  )

  if (!contact) return null
  const message = await inboxMessages().findOne(
    { inboxId, contactId: contact._id, fromMe: false, waId },
    { projection: { _id: 1 } },
  )

  return message
    ? {
        botId,
        inboxId,
        contactId: contact._id,
        waId,
        marked: contact.marked,
        messageId: message._id,
      }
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
  options: WriteOptions = {},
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
    at: now,
  }

  return setTranscript(target, media, field, options)
}

/** Sets the media and the transcript field, under `writeTranscript`'s conditions. */
export async function setTranscript(
  target: TranscriptTarget,
  media: MessageMedia,
  field: TranscriptField,
  options: WriteOptions = {},
): Promise<boolean> {
  const transcript: TranscriptField = {
    ...field,
    ...(options.fence === undefined ? {} : { fence: options.fence }),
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
    { $set: { media, transcript } },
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

  return {
    media,
    transcript: doneView(openTranscript(keys, botId, contactId, doc.waId, field), language),
  }
}

/** A finished transcript as shown. */
export function doneView(text: string | null, language: string | null): MessageView['transcript'] {
  // A text that no longer opens shows as failed, never as an empty transcript.
  return text === null ? { state: 'failed', language: null } : { state: 'done', language, text }
}

/** The most transcript text one page carries; the rest comes with `next`. */
export const PAGE_TRANSCRIPT_CHARS = 60_000

/** Messages read from the database at a time, so a page full early leaves the rest unread. */
export const PAGE_READ_BATCH = 10

type PageDoc = Pick<MessageDoc, '_id' | 'at' | 'waId' | 'media' | 'transcript'>

/** `pageOf` over messages whose transcripts are sealed on this server. */
export const transcriptPage = <T extends PageDoc>(
  keys: SessionSealKeys,
  botId: string,
  contactId: ObjectId,
  docs: AsyncIterable<T>,
  cursor: Cursor | undefined,
  base: (doc: T) => MessageView,
) =>
  pageOf(docs, cursor, (doc) => ({
    ...base(doc),
    ...(doc.media ? transcriptView(keys, botId, contactId, doc) : {}),
  }))

/**
 * A page of messages, newest first, with their media and transcripts, holding at most
 * `PAGE_TRANSCRIPT_CHARS` of transcript text. Messages are read only until the page is full, and
 * a transcript is opened only while it has room; one too long goes on in the next page from where
 * this one stopped, then the older messages, so following `next` gives every text once, whole.
 */
export async function pageOf<T extends PageDoc>(
  docs: AsyncIterable<T> | Iterable<T>,
  cursor: Cursor | undefined,
  viewOf: (doc: T) => MessageView,
): Promise<{ messages: MessageView[]; next: string | null }> {
  const page: MessageView[] = []
  let left = PAGE_TRANSCRIPT_CHARS
  let previous: T | undefined
  let read = 0

  // Leaving the loop early closes the database cursor.
  for await (const doc of docs) {
    const first = read++ === 0
    const view = viewOf(doc)
    const { transcript } = view
    const text = transcript?.text

    if (transcript && text !== undefined) {
      // Out of room: stop before this text; the first message always has room.
      if (left === 0) return { messages: page, next: cursorOf(previous!.at, previous!._id) }
      const from = first && cursor?.offset && doc._id.equals(cursor.id) ? cursor.offset : 0
      const part = text.slice(from, from + left)
      const more = from + part.length < text.length

      left -= part.length
      view.transcript = {
        ...transcript,
        text: part,
        ...(from ? { from } : {}),
        ...(more ? { more } : {}),
      }
      if (more)
        return { messages: [...page, view], next: cursorOf(doc.at, doc._id, from + part.length) }
    }
    page.push(view)
    previous = doc
  }

  return {
    messages: page,
    next: read === PAGE_LIMIT && previous ? cursorOf(previous.at, previous._id) : null,
  }
}
