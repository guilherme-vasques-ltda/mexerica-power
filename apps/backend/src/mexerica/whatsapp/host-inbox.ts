// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the notice store keeps its operations together */
//
// The server's half of the inbox when the bridge lives on the bot's computer (MEP-397):
// message notices carry no text, names or numbers — only the bot, the attempt, a hash of the
// chat, the WhatsApp id, kind and time. The server stores the notice and the wake intent;
// the sealed content stays on that computer, sealed there, and is fetched only through the
// host bridge when the app or the bot asks. Nothing here needs the session key.
import { createHmac, randomBytes } from 'node:crypto'

import { ObjectId } from 'mongodb'

import {
  afterCursor,
  cursorOf,
  inboxContacts,
  inboxes,
  inboxMessages,
  isDuplicate,
  PAGE_LIMIT,
  parseObjectId,
  readyInbox,
  wakeFields,
} from './inbox-docs'
import { readScope } from './inbox-history'
import { cleanRetired, inboxIsLive } from './inbox-life'
import { doneView, pageOf } from './inbox-transcript'
import { storedView } from './stored-media'

import type {
  ContactDoc,
  Cursor,
  ForgottenChat,
  ForgottenTranscript,
  MessageDoc,
  WakeRequest,
} from './inbox-docs'
import type { LiveInbox } from './inbox-life'
import type { BotView } from './inbox-history'
import type { ContactView, MessageView } from './inbox-views'
import type { MessageMedia } from './transcript-field'

export type MessageNotice = {
  account: string
  generation?: number
  id: string
  /** HMAC of the chat under the host's key; the address itself never leaves that computer. */
  chatKey: string
  fromMe: boolean
  group: boolean
  kind: 'text' | 'other'
  /** An audio, video, photo or document: its kind and length, never its name or type. */
  media?: MessageMedia
  timestamp: number
  history?: boolean
}

export type NoticeOptions = {
  stillLive?: () => Promise<boolean>
  generation?: number
  wake?: WakeRequest
  history?: true
}

/** Content read back from the bot computer for some notices, keyed by WhatsApp id. */
export type HostMessageContent = {
  text?: string
  senderName?: string
  media?: MessageMedia
  /** What its audio or video says, kept on the bot computer. */
  transcript?: string
}
export type HostContentReader = (
  botId: string,
  chatKey: string,
  waIds: string[],
) => Promise<Map<string, HostMessageContent>>

/** A reply the bot sent, kept as a notice; its text lives on the bot computer. */
export type NoticeSentReply = {
  id?: string
  text: string
  media?: MessageMedia
  at: Date
  stillLive: () => Promise<boolean>
}

/**
 * The notice inbox over the same collections as the sealed inbox. Contacts are keyed by the
 * host's chat hash; their sealed address stays empty until the host bridge is asked, and
 * views carry no text: the app reads content from the host, the server only counts and wakes.
 */
export function hostInboxNoticeStore(readContent?: HostContentReader) {
  const contactView = async (doc: ContactDoc): Promise<ContactView> => ({
    id: doc._id.toHexString(),
    name: null,
    maskedNumber: null,
    group: doc.group,
    marked: doc.marked,
    unread: await inboxMessages().countDocuments({
      contactId: doc._id,
      fromMe: false,
      history: { $ne: true },
      ...(doc.readAt ? { receivedAt: { $gt: doc.readAt } } : {}),
    }),
    lastAt: doc.lastAt.toISOString(),
  })

  return {
    async receiveNotice(
      botId: string,
      notice: MessageNotice,
      now: Date,
      options: NoticeOptions = {},
    ): Promise<boolean> {
      if (!/^[a-f0-9]{64}$/.test(notice.chatKey)) return false
      const at = new Date(Math.min(notice.timestamp * 1000, now.getTime()))
      const inboxId = await liveNoticeInboxId(botId, options.generation ?? 0)

      if (!inboxId) return false
      const contact = await noticeContact(inboxId, botId, notice, at, options.history)
      const _id = new ObjectId()

      try {
        await inboxMessages().insertOne({
          _id,
          inboxId,
          botId,
          contactId: contact._id,
          waId: notice.id,
          fromMe: notice.fromMe,
          kind: notice.kind,
          ...(notice.media ? { media: notice.media } : {}),
          sealed: null,
          at,
          receivedAt: options.history ? at : now,
          ...(options.history ? { history: true as const } : {}),
          ...wakeFields(options.wake, contact, notice.fromMe),
          notice: true,
        } as MessageDoc)
      } catch (error) {
        if (isDuplicate(error)) return false
        throw error
      }
      if (!(await (options.stillLive?.() ?? true)) || !(await inboxIsLive(inboxId))) {
        await inboxMessages().deleteOne({ _id })
        await dropNoticeIfEmpty(contact._id, new Date())

        return false
      }

      return true
    },

    async contacts(botId: string, cursor?: Cursor, view?: BotView) {
      const inboxId = await liveNoticeInboxId(botId, 0, false)
      const scope = await readScope(botId, view)
      const docs = inboxId
        ? await inboxContacts()
            .find({ inboxId, ...scope.contact, ...afterCursor('lastAt', cursor) })
            .sort({ lastAt: -1, _id: -1 })
            .limit(PAGE_LIMIT)
            .toArray()
        : []
      const last = docs.length === PAGE_LIMIT ? docs.at(-1) : undefined

      return {
        contacts: await Promise.all(docs.map(contactView)),
        next: last ? cursorOf(last.lastAt, last._id) : null,
      }
    },

    /** Newest first; null when the contact is not one of this bot's, or not in `view`. */
    async messages(botId: string, contactId: string, cursor?: Cursor, view?: BotView) {
      const _id = parseObjectId(contactId)
      const inboxId = await liveNoticeInboxId(botId, 0, false)

      if (!_id || !inboxId) return null
      const scope = await readScope(botId, view)
      const contact = await inboxContacts().findOne({ _id, inboxId, botId, ...scope.contact })

      if (!contact) return null
      const docs = await inboxMessages()
        .find({ contactId: contact._id, ...scope.message, ...afterCursor('at', cursor) })
        .sort({ at: -1, _id: -1 })
        .limit(PAGE_LIMIT)
        .toArray()

      const chatKey = contact.key.startsWith('notice:') ? contact.key.slice(7) : null
      const content =
        readContent && chatKey && docs.length
          ? await readContent(
              botId,
              chatKey,
              docs.map((doc) => doc.waId),
            ).catch(() => new Map<string, HostMessageContent>())
          : new Map<string, HostMessageContent>()

      return pageOf(docs, cursor, (doc): MessageView => {
        const kept = content.get(doc.waId)

        return {
          id: doc._id.toHexString(),
          fromMe: doc.fromMe,
          by: doc.fromMe ? ((doc as { by?: 'bot' }).by ?? 'phone') : 'contact',
          ...(doc.delivery ? { delivery: doc.delivery } : {}),
          kind: doc.kind,
          text: kept?.text || null,
          senderName: kept?.senderName ?? null,
          at: doc.at.toISOString(),
          ...mediaView(doc, kept),
          ...(doc.stored ? { stored: storedView(doc.stored) } : {}),
        }
      })
    },

    async update(
      botId: string,
      contactId: string,
      patch: { marked?: boolean; read?: true },
      now = new Date(),
    ) {
      const _id = parseObjectId(contactId)
      const inboxId = await liveNoticeInboxId(botId, 0, false)

      if (!_id || !inboxId) return null
      const set = {
        ...(patch.marked !== undefined ? { marked: patch.marked } : {}),
        ...(patch.read ? { readAt: now } : {}),
      }
      const doc = await inboxContacts().findOneAndUpdate(
        { _id, inboxId, botId },
        { $set: set },
        { returnDocument: 'after' },
      )

      return doc ? contactView(doc) : null
    },

    async forget(botId: string, contactId: string) {
      const _id = parseObjectId(contactId)
      const inboxId = await liveNoticeInboxId(botId, 0, false)
      const contact = _id && inboxId ? await inboxContacts().findOne({ _id, inboxId, botId }) : null

      if (!contact || !inboxId) return false
      // Noted first, so a server that stops halfway still has it deleted on the bot computer.
      await noteForgotten(inboxId, contact)
      await inboxContacts().deleteOne({ _id: contact._id })
      await inboxMessages().deleteMany({ contactId: contact._id })

      return true
    },

    async contact(botId: string, contactId: string, view?: BotView) {
      const _id = parseObjectId(contactId)
      const inboxId = await liveIdOf(botId)

      if (!_id || !inboxId) return null
      const scope = await readScope(botId, view)
      const doc = await inboxContacts().findOne({ _id, inboxId, botId, ...scope.contact })

      return doc ? contactView(doc) : null
    },

    liveId: (botId: string) => liveIdOf(botId),

    async chatKeyOf(botId: string, contactId: string): Promise<string | null> {
      const _id = parseObjectId(contactId)
      const inboxId = await liveIdOf(botId)
      const doc = _id && inboxId ? await inboxContacts().findOne({ _id, inboxId, botId }) : null

      return doc?.key.startsWith('notice:') ? doc.key.slice(7) : null
    },

    /** The chat a reply goes to, by the notice's key; never an address, nor one not in `view`. */
    async replyTargetHost(botId: string, contactId: string, inReplyTo?: string, view?: BotView) {
      const _id = parseObjectId(contactId)
      const inboxId = _id ? await liveIdOf(botId) : null
      const scope = await readScope(botId, view)
      const contact =
        _id && inboxId
          ? await inboxContacts().findOne({ _id, inboxId, botId, ...scope.contact })
          : null
      const chatKey = contact?.key.startsWith('notice:') ? contact.key.slice(7) : null

      if (!contact || !chatKey) return null
      const lastIn = await inboxMessages().findOne(
        { contactId: contact._id, fromMe: false, history: { $ne: true } },
        { sort: { at: -1 }, projection: { at: 1 } },
      )
      const quotedId = inReplyTo ? parseObjectId(inReplyTo) : null
      const quoted =
        quotedId &&
        (await inboxMessages().findOne({ _id: quotedId, contactId: contact._id, ...scope.message }))

      return {
        contactId: contact._id.toHexString(),
        chat: chatKey,
        chatKey,
        group: contact.group,
        marked: contact.marked,
        lastIn: lastIn?.at ?? null,
        ...(quoted && quoted.waId ? { quote: { id: quoted.waId, fromMe: quoted.fromMe } } : {}),
      }
    },

    async keepSent(botId: string, contactId: string, sent: NoticeSentReply): Promise<boolean> {
      const _id = parseObjectId(contactId)
      const inboxId = _id ? await liveIdOf(botId) : null
      const contact = _id && inboxId ? await inboxContacts().findOne({ _id, inboxId, botId }) : null

      if (!contact || !inboxId) return false
      const waId = sent.id ?? `unconfirmed-${new ObjectId().toHexString()}`
      const messageId = new ObjectId()
      const now = new Date()

      try {
        await inboxMessages().insertOne({
          _id: messageId,
          inboxId,
          botId,
          contactId: contact._id,
          waId,
          fromMe: true,
          by: 'bot',
          ...(sent.id ? {} : { delivery: 'unknown' as const }),
          kind: sent.media ? 'other' : 'text',
          ...(sent.media ? { media: sent.media } : {}),
          sealed: null,
          at: sent.at,
          receivedAt: now,
          notice: true,
        } as MessageDoc)
      } catch (error) {
        if (!isDuplicate(error)) throw error
        await inboxMessages().updateOne(
          { contactId: contact._id, fromMe: true, waId },
          { $set: { by: 'bot' } },
        )

        return false
      }
      const kept =
        (await sent.stillLive()) &&
        (await inboxIsLive(inboxId)) &&
        Boolean(await inboxContacts().findOne({ _id: contact._id }, { projection: { _id: 1 } }))

      if (!kept) {
        await inboxMessages().deleteOne({ _id: messageId })

        return false
      }
      await inboxContacts().updateOne(
        { _id: contact._id },
        { $max: { lastAt: sent.at }, $set: { touchedAt: now } },
      )

      return true
    },

    async wipe(botId: string, generation: number) {
      const { retireInbox } = await import('./inbox-life')

      await retireInbox(botId, new Date(), { upTo: generation })
    },

    async expire(botId: string, days: number, now: Date) {
      const inboxId = await liveNoticeInboxId(botId, 0, false)

      if (!inboxId) return
      const cut = new Date(now.getTime() - days * 86_400_000)

      await inboxMessages().deleteMany({ inboxId, receivedAt: { $lt: cut } })
      for await (const contact of inboxContacts().find({
        inboxId,
        marked: false,
        touchedAt: { $lt: cut },
      })) {
        // Not noted as forgotten: the bot computer goes by each message's age, so one that is still
        // to be handed over when it comes back is never taken for an old one.
        await dropNoticeIfEmpty(contact._id, cut)
      }
    },

    /** The chats still here, by the key the bot computer knows them by. */
    async chatKeys(botId: string): Promise<string[]> {
      const inboxId = await liveNoticeInboxId(botId, 0, false)
      const kept = inboxId
        ? await inboxContacts()
            .find({ inboxId, key: /^notice:/ }, { projection: { key: 1 } })
            .toArray()
        : []

      return kept.map(({ key }) => key.slice('notice:'.length))
    },

    /**
     * The chats still to be deleted on the bot computer, with what came after each was forgotten.
     * One whose contact is still here is left for later: its deletion has not finished.
     */
    async forgotten(botId: string) {
      const inbox = await inboxes().findOne({ botId, retired: false })
      const chats: (Pick<ForgottenChat, 'id' | 'at' | 'chatKey'> & {
        keep: string[]
        keepChat: boolean
      })[] = []

      for (const { id, at, contactId, chatKey } of inbox?.forgotten ?? []) {
        if (await inboxContacts().findOne({ _id: contactId }, { projection: { _id: 1 } })) continue
        const again = await inboxContacts().findOne({
          inboxId: inbox!._id,
          key: `notice:${chatKey}`,
        })
        const kept = again
          ? await inboxMessages()
              .find({ contactId: again._id }, { projection: { waId: 1 } })
              .toArray()
          : []

        chats.push({
          id,
          at,
          chatKey,
          keep: kept.map(({ waId }) => waId),
          keepChat: again !== null,
        })
      }

      return chats
    },

    async forgottenThere(botId: string, id: ObjectId): Promise<void> {
      await inboxes().updateOne({ botId, retired: false }, { $pull: { forgotten: { id } } })
    },

    /** The transcripts still to be deleted on the bot computer. */
    async forgottenTranscripts(botId: string): Promise<ForgottenTranscript[]> {
      return (await inboxes().findOne({ botId, retired: false }))?.forgottenTranscripts ?? []
    },

    async transcriptForgottenThere(
      botId: string,
      { chatKey, waId }: ForgottenTranscript,
    ): Promise<void> {
      await inboxes().updateOne(
        { botId, retired: false },
        { $pull: { forgottenTranscripts: { chatKey, waId } } },
      )
    },

    cleanRetired: (now: Date) => cleanRetired(now),
  }
}

export type HostNoticeInbox = ReturnType<typeof hostInboxNoticeStore>

/** A message's media, and its transcript once the bot computer gave the text. */
function mediaView(
  doc: MessageDoc,
  kept: HostMessageContent | undefined,
): Pick<MessageView, 'media' | 'transcript'> {
  const found = doc.media ?? kept?.media
  const field = doc.transcript

  if (!found) return {}
  const media = { type: found.type, seconds: found.seconds }
  const language = field?.language ?? null

  // Done, with the computer away: like the message's text, it is just not there now.
  if (!field || (field.state === 'done' && !kept)) return { media }
  if (field.state !== 'done') return { media, transcript: { state: field.state, language } }

  return { media, transcript: doneView(kept?.transcript ?? null, language) }
}

let indexed: Promise<unknown> | undefined

/** Asked once per start; a server whose notices already repeat still takes messages. */
function readyNotices(): Promise<unknown> {
  indexed ??= readyInbox().catch(() => console.warn('[mexerica-whatsapp] inbox_index_failed'))

  return indexed
}

const inboxesCol = () => inboxContacts().db.collection('mexerica_whatsapp_inboxes')

async function liveNoticeInboxId(
  botId: string,
  generation = 0,
  create = true,
): Promise<ObjectId | null> {
  await readyNotices()
  const col = inboxesCol()
  const found = await col.findOne(
    { botId, retired: false },
    { projection: { _id: 1, generation: 1 } },
  )

  if (found) return found._id as ObjectId
  if (!create) return null
  const _id = new ObjectId()

  await col
    .insertOne({
      _id,
      botId,
      generation,
      key: null,
      retired: false,
      retiredAt: null,
      cleanedAt: null,
      createdAt: new Date(),
      noticeOnly: true,
    })
    .catch((error: unknown) => {
      if (!isDuplicate(error)) throw error
    })

  const again = await col.findOne({ botId, retired: false }, { projection: { _id: 1 } })

  return (again?._id as ObjectId | undefined) ?? null
}

async function liveIdOf(botId: string): Promise<ObjectId | null> {
  const found = await inboxesCol().findOne({ botId, retired: false }, { projection: { _id: 1 } })

  return (found?._id as ObjectId | undefined) ?? null
}

async function noticeContact(
  inboxId: ObjectId,
  botId: string,
  notice: MessageNotice,
  at: Date,
  history?: true,
): Promise<ContactDoc> {
  const now = new Date()
  const _id = new ObjectId()
  const doc = await inboxContacts().findOneAndUpdate(
    { inboxId, key: `notice:${notice.chatKey}` },
    {
      ...(history ? {} : { $max: { lastAt: at } }),
      $set: { touchedAt: now, ...(history ? {} : { historyOnly: false }) },
      $setOnInsert: {
        ...(history ? { historyOnly: true, lastAt: at } : {}),
        _id,
        botId,
        sealed: null,
        group: notice.group,
        marked: false,
        readAt: null,
        createdAt: now,
      },
    },
    { upsert: true, returnDocument: 'after' },
  )

  if (!doc) throw new Error('contact not stored')

  return doc
}

async function dropNoticeIfEmpty(contactId: ObjectId, before: Date): Promise<void> {
  if (await inboxMessages().findOne({ contactId }, { projection: { _id: 1 } })) return
  await inboxContacts().deleteOne({ _id: contactId, marked: false, touchedAt: { $lte: before } })
}

async function noteForgotten(inboxId: ObjectId, contact: ContactDoc): Promise<void> {
  if (!contact.key.startsWith('notice:')) return
  const chat = {
    id: new ObjectId(),
    at: new Date(),
    contactId: contact._id,
    chatKey: contact.key.slice(7),
  }

  await inboxes().updateOne({ _id: inboxId }, { $push: { forgotten: chat } })
}

/** The chat hash the host bridge puts on a notice: HMAC of the chat under the host key. */
export function noticeChatKey(hostKey: Buffer, chat: string): string {
  return createHmac('sha256', hostKey).update(`mexerica-whatsapp-notice\n${chat}`).digest('hex')
}

export function randomNoticeKey(): Buffer {
  return randomBytes(32)
}
