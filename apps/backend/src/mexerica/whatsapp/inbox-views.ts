import { groupCode } from './draft-context'
import { contactContext, inboxMessages, messageContext, open } from './inbox-docs'
import { maskNumber } from './settings'

import type { ReadScope } from './inbox-history'
import type { ContactDoc, ContactSecret, MessageDoc, MessageSecret } from './inbox-docs'
import type { SessionSealKeys } from './session-crypto'
import type { StoredMediaView } from './stored-media'
import type { MessageMedia, TranscriptState } from './transcript-field'

/** What the inbox routes and the bot's tools show of a contact and a message. */
export type ContactView = {
  id: string
  name: string | null
  maskedNumber: string | null
  group: boolean
  groupCode?: string
  marked: boolean
  unread: number
  lastAt: string
  /** The newest message, cut short; absent from older servers. */
  last?: LastMessage
}

/** Who wrote a message: the contact, the bot through its reply tool, or the owner's phone. */
export type MessageAuthor = 'contact' | 'bot' | 'phone'

export type LastMessage = {
  by: MessageAuthor
  kind: 'text' | 'other'
  text?: string
  media?: MessageMedia['type']
  at: string
}

/** Longest text of the newest message shown in the contact list. */
export const LAST_TEXT_CHARS = 120

export type MessageView = {
  maskedNumber?: string
  id: string
  fromMe: boolean
  by: MessageAuthor
  /** A bot reply the bridge never confirmed: it may or may not have gone out. */
  delivery?: 'unknown'
  kind: 'text' | 'other'
  text: string | null
  senderName: string | null
  at: string
  /** An audio or video; with its transcript when the owner turned transcription on. */
  media?: MessageMedia
  transcript?: {
    state: TranscriptState
    language: string | null
    text?: string
    /** Where `text` starts in the whole transcript, when it is not the beginning. */
    from?: number
    /** The text goes on in the next page. */
    more?: true
  }
  /** Where its audio or video went in the bot's own storage. */
  stored?: StoredMediaView
}

export const authorOf = (doc: Pick<MessageDoc, 'fromMe' | 'by'>): MessageAuthor =>
  doc.fromMe ? (doc.by ?? 'phone') : 'contact'

/** The contact's newest message, its text cut short; undefined when none is left. */
export async function lastMessage(
  keys: SessionSealKeys,
  contact: Pick<ContactDoc, '_id' | 'botId'>,
  scope: ReadScope,
): Promise<LastMessage | undefined> {
  const message = await inboxMessages().findOne(
    { contactId: contact._id, ...scope.message },
    {
      sort: { at: -1, _id: -1 },
      projection: { waId: 1, fromMe: 1, by: 1, kind: 1, sealed: 1, media: 1, at: 1 },
    },
  )

  if (!message) return undefined
  const text = open<MessageSecret>(
    keys,
    messageContext(contact.botId, contact._id, message.waId),
    message.sealed,
  )?.text

  return {
    by: authorOf(message),
    kind: message.kind,
    ...(text !== undefined ? { text: text.slice(0, LAST_TEXT_CHARS) } : {}),
    ...(message.media ? { media: message.media.type } : {}),
    at: message.at.toISOString(),
  }
}

/** A contact as the apps and the bot see it: a masked number, never the address. */
export async function contactViewOf(
  keys: SessionSealKeys,
  doc: ContactDoc,
  scope: ReadScope,
): Promise<ContactView> {
  const secret = open<ContactSecret>(keys, contactContext(doc.botId, doc._id), doc.sealed)
  const [unread, last] = await Promise.all([
    inboxMessages().countDocuments({
      contactId: doc._id,
      fromMe: false,
      // History arrives already read.
      history: { $ne: true },
      ...scope.message,
      ...(doc.readAt ? { receivedAt: { $gt: doc.readAt } } : {}),
    }),
    lastMessage(keys, doc, scope),
  ])

  return {
    id: doc._id.toHexString(),
    name:
      secret?.name ?? (doc.historyOnly && scope.historyNames ? secret?.historyName : null) ?? null,
    maskedNumber: secret?.chat.endsWith('@s.whatsapp.net') ? maskNumber(secret.chat) : null,
    group: doc.group,
    ...(doc.group ? { groupCode: groupCode(doc._id.toHexString()) } : {}),
    marked: doc.marked,
    unread,
    lastAt: doc.lastAt.toISOString(),
    ...(last ? { last } : {}),
  }
}
