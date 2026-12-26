import { record, text } from './contract.ts'

/** Who wrote a message: the contact, the bot through its reply tool, or the owner's phone. */
export type MessageAuthor = 'contact' | 'bot' | 'phone'
export type MediaKind = 'audio' | 'video' | 'image' | 'document'
export type StoredState = 'saving' | 'saved' | 'not_saved' | 'removed'

/** A media file the server saved in the bot's storage; the bytes are read only on demand. */
export type StoredMedia = {
  state: StoredState
  fileId: string | null
  name: string | null
  size: number | null
  contentType: string | null
}

export type WhatsappMessage = {
  maskedNumber?: string | null
  id: string
  by: MessageAuthor
  /** A bot reply the server never saw confirmed: it may or may not have gone out. */
  unconfirmed: boolean
  kind: 'text' | 'other'
  text: string | null
  senderName: string | null
  at: string
  media: { type: MediaKind; seconds: number | null } | null
  transcript: string | null
  stored: StoredMedia | null
}

export type MessagesPage = { messages: WhatsappMessage[]; next: string | null }

/** The newest message of a contact, as the contact list shows it. */
export type LastMessage = { by: MessageAuthor; text: string | null; media: MediaKind | null }

const AUTHORS: readonly MessageAuthor[] = ['contact', 'bot', 'phone']
const MEDIA: readonly MediaKind[] = ['audio', 'video', 'image', 'document']
const STORED: readonly StoredState[] = ['saving', 'saved', 'not_saved', 'removed']
const MESSAGE_ID = /^[a-f0-9]{24}$/u
const FILE_ID = /^[\w-]{1,128}$/u
/** The contact list shows at most this much of the newest message. */
const LAST_TEXT = 200
/** The server keeps at most this much text of one message. */
const MAX_TEXT = 16_384

const oneOf = <T extends string>(list: readonly T[], value: unknown): T | null =>
  list.find((entry) => entry === value) ?? null

const count = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null

/** An older server has no `by`: what came from the number was then always the phone's. */
const authorOf = (body: Record<string, unknown>): MessageAuthor =>
  oneOf(AUTHORS, body.by) ?? (body.fromMe === true ? 'phone' : 'contact')

function parseStored(value: unknown): StoredMedia | null {
  const body = record(value)
  const state = oneOf(STORED, body.state)

  if (!state) return null
  const fileId = typeof body.fileId === 'string' && FILE_ID.test(body.fileId) ? body.fileId : null

  return {
    state: state === 'saved' && !fileId ? 'not_saved' : state,
    fileId: state === 'saved' ? fileId : null,
    name: text(body.name, 200),
    size: count(body.size),
    contentType: text(body.contentType, 120),
  }
}

export function parseLast(value: unknown): LastMessage | null {
  const body = record(value)

  if (!Object.keys(body).length) return null

  return {
    by: authorOf(body),
    text: typeof body.text === 'string' ? Array.from(body.text).slice(0, LAST_TEXT).join('') : null,
    media: oneOf(MEDIA, body.media),
  }
}

function parseMessage(value: unknown): WhatsappMessage | null {
  const body = record(value)
  const at = text(body.at, 40)

  if (typeof body.id !== 'string' || !MESSAGE_ID.test(body.id) || !at) return null
  const media = record(body.media)
  const type = oneOf(MEDIA, media.type)

  return {
    id: body.id,
    by: authorOf(body),
    unconfirmed: body.delivery === 'unknown',
    kind: body.kind === 'text' ? 'text' : 'other',
    text: text(body.text, MAX_TEXT),
    senderName: text(body.senderName, 200),
    ...(typeof body.maskedNumber === 'string' ? { maskedNumber: text(body.maskedNumber, 40) } : {}),
    at,
    media: type ? { type, seconds: count(media.seconds) } : null,
    transcript: text(record(body.transcript).text, MAX_TEXT),
    stored: parseStored(body.stored),
  }
}

/** `GET .../contacts/:id/messages`: newest first, and the cursor of the older page. */
export function parseMessagesPage(value: unknown, cursor: RegExp): MessagesPage {
  const body = record(value)
  const messages = Array.isArray(body.messages) ? body.messages.map(parseMessage) : []
  const next = typeof body.next === 'string' && cursor.test(body.next) ? body.next : null

  return { messages: messages.filter((message) => message !== null), next }
}

/**
 * Every loaded message once, newest first. A long transcript may go on in the next page under
 * the same message: its parts are joined in one bubble.
 */
export function conversationOf(pages: readonly (MessagesPage | null | undefined)[]) {
  const byId = new Map<string, WhatsappMessage>()

  for (const page of pages)
    for (const message of page?.messages ?? []) {
      const seen = byId.get(message.id)

      if (!seen) byId.set(message.id, message)
      else if (message.transcript)
        byId.set(message.id, { ...seen, transcript: (seen.transcript ?? '') + message.transcript })
    }

  return [...byId.values()]
}
