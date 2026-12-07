import { ObjectId } from 'mongodb'

import {
  afterCursor,
  contactContext,
  contactKey,
  cursorOf,
  inboxContacts,
  inboxMessages,
  isDuplicate,
  MAX_KEPT_TEXT,
  messageContext,
  open,
  PAGE_LIMIT,
  parseObjectId,
  renameContact,
  wakeFields,
} from './inbox-docs'
import { historyRefused, markHistoryRead, markWiped } from './inbox-history'
import { cleanRetired, inboxIsLive, liveInbox, rekeyInbox, retireInbox } from './inbox-life'
import { PAGE_READ_BATCH, transcriptPage } from './inbox-transcript'
import { keepSentReply } from './inbox-sent'
import { authorOf, contactViewOf } from './inbox-views'
import { sealSessionValue } from './session-crypto'
import { maskNumber } from './settings'
import { storedView } from './stored-media'

import type {
  ContactDoc,
  ContactSecret,
  Cursor,
  InboxIncoming,
  MessageSecret,
  ReceiveOptions,
} from './inbox-docs'
import type { SentReply } from './inbox-sent'
import type { LiveInbox } from './inbox-life'
import type { ContactView, MessageView } from './inbox-views'
import type { SessionSealKeys } from './session-crypto'

export { inboxContacts, inboxes, inboxMessages, parseCursor } from './inbox-docs'
export type { InboxIncoming } from './inbox-docs'
export type { ContactView, MessageView } from './inbox-views'

/**
 * The bot's WhatsApp inbox: who wrote (one contact per chat) and what arrived, kept on this server
 * only for the bot's retention period. The chat address, names and text are sealed with the
 * session key, each value tied to its contact; a contact is found by a hash of its address under
 * the inbox's own key, so the database alone never shows a phone number. The apps address a
 * contact by its id and only see a masked number.
 */
export function mongoInbox(keys: () => SessionSealKeys) {
  const contactView = (doc: ContactDoc) => contactViewOf(keys(), doc)
  /** One of the bot's live contacts; null for another bot's, a retired inbox's or a bad id. */
  const contactDoc = async (botId: string, contactId: string) => {
    const _id = parseObjectId(contactId)
    const inbox = _id && (await liveInbox(keys(), botId, false))

    return inbox && inboxContacts().findOne({ _id, inboxId: inbox.id, botId })
  }

  /**
   * The chat's contact, created on first sight and touched now, before its message is stored:
   * retention never deletes a contact a message is arriving for. The hash never changes for the
   * life of the inbox, so every server copy finds the same contact.
   */
  const contactOf = async (botId: string, inbox: LiveInbox, message: InboxIncoming, at: Date) => {
    const key = contactKey(inbox.key, message.chat)
    const _id = new ObjectId()
    const now = new Date()
    const upsert = () =>
      inboxContacts().findOneAndUpdate(
        { inboxId: inbox.id, key },
        {
          $max: { lastAt: at },
          $set: { touchedAt: now },
          $setOnInsert: {
            _id,
            botId,
            sealed: sealSessionValue(
              keys(),
              contactContext(botId, _id),
              JSON.stringify({ chat: message.chat } satisfies ContactSecret),
            ),
            group: message.group,
            marked: false,
            readAt: null,
            createdAt: now,
          },
        },
        { upsert: true, returnDocument: 'after' },
      )
    const doc = await upsert().catch(async (error: unknown) => {
      if (isDuplicate(error)) return upsert()
      throw error
    })

    if (!doc) throw new Error('contact not stored')

    return doc
  }

  /** Deletes an unmarked contact with no message left that nothing touched since `before`. */
  const dropIfEmpty = async (contactId: ObjectId, before: Date) => {
    if (await inboxMessages().findOne({ contactId }, { projection: { _id: 1 } })) return
    await inboxContacts().deleteOne({ _id: contactId, marked: false, touchedAt: { $lte: before } })
  }

  return {
    /**
     * Keeps one message, once: every server copy hears every bridge event, and a message is
     * unique by its chat, direction and id. `stillLive` is asked again after the write; when the
     * number or the inbox went away meanwhile, what this call wrote is taken back.
     */
    async receive(
      botId: string,
      message: InboxIncoming,
      now: Date,
      { stillLive = async () => true, generation = 0, wake, history }: ReceiveOptions = {},
    ): Promise<boolean> {
      const at = new Date(Math.min(message.timestamp * 1000, now.getTime()))

      if (history && (await historyRefused(botId, at))) return false
      const inbox = await liveInbox(keys(), botId, { generation })

      if (!inbox) return false
      const contact = await contactOf(botId, inbox, message, at)
      const text = message.kind === 'text' ? message.text?.slice(0, MAX_KEPT_TEXT) : undefined
      const secret: MessageSecret = {
        ...(text !== undefined ? { text } : {}),
        ...(message.group ? { sender: message.sender } : {}),
        ...(message.group && message.pushName ? { senderName: message.pushName } : {}),
      }
      const _id = new ObjectId()
      const sealed = Object.keys(secret).length
        ? sealSessionValue(
            keys(),
            messageContext(botId, contact._id, message.id),
            JSON.stringify(secret),
          )
        : null

      try {
        await inboxMessages().insertOne({
          _id,
          inboxId: inbox.id,
          botId,
          contactId: contact._id,
          waId: message.id,
          fromMe: message.fromMe,
          kind: message.kind,
          sealed,
          at,
          receivedAt: history ? at : now,
          ...wakeFields(wake, contact, message.fromMe),
        })
      } catch (error) {
        if (isDuplicate(error)) return false
        throw error
      }
      if (!(await stillLive()) || !(await inboxIsLive(inbox.id))) {
        await inboxMessages().deleteOne({ _id })
        await dropIfEmpty(contact._id, new Date())

        return false
      }
      if (history && !message.fromMe) await markHistoryRead(contact._id, at)
      await renameContact(keys(), contact, message)

      return true
    },

    /** The bot's own reply, into the chat it answered; never brings back a deleted one. */
    keepSent: (botId: string, contactId: string, sent: SentReply) =>
      keepSentReply(keys(), botId, contactId, sent),

    async contacts(botId: string, cursor?: Cursor) {
      const inbox = await liveInbox(keys(), botId, false)

      if (!inbox) return { contacts: [], next: null }
      const docs = await inboxContacts()
        .find({ inboxId: inbox.id, ...afterCursor('lastAt', cursor) })
        .sort({ lastAt: -1, _id: -1 })
        .limit(PAGE_LIMIT)
        .toArray()
      const last = docs.length === PAGE_LIMIT ? docs.at(-1) : undefined

      return {
        contacts: await Promise.all(docs.map(contactView)),
        next: last ? cursorOf(last.lastAt, last._id) : null,
      }
    },

    async contact(botId: string, contactId: string): Promise<ContactView | null> {
      const doc = await contactDoc(botId, contactId)

      return doc ? contactView(doc) : null
    },

    /** Newest first; null when the contact is not one of this bot's. */
    async messages(botId: string, contactId: string, cursor?: Cursor) {
      const contact = await contactDoc(botId, contactId)

      if (!contact) return null
      const docs = inboxMessages()
        .find({ contactId: contact._id, ...afterCursor('at', cursor) })
        .sort({ at: -1, _id: -1 })
        .limit(PAGE_LIMIT)
        .batchSize(PAGE_READ_BATCH)

      return transcriptPage(keys(), botId, contact._id, docs, cursor, (doc): MessageView => {
        const context = messageContext(botId, contact._id, doc.waId)
        const secret = open<MessageSecret>(keys(), context, doc.sealed)

        return {
          id: doc._id.toHexString(),
          fromMe: doc.fromMe,
          by: authorOf(doc),
          ...(doc.delivery ? { delivery: doc.delivery } : {}),
          kind: doc.kind,
          text: secret?.text ?? null,
          senderName: secret?.senderName ?? null,
          at: doc.at.toISOString(),
          ...(doc.stored ? { stored: storedView(doc.stored) } : {}),
        }
      })
    },

    async update(
      botId: string,
      contactId: string,
      patch: { marked?: boolean; read?: true },
      now = new Date(),
    ): Promise<ContactView | null> {
      const contact = await contactDoc(botId, contactId)
      const set = {
        ...(patch.marked !== undefined ? { marked: patch.marked } : {}),
        ...(patch.read ? { readAt: now } : {}),
      }
      const doc =
        contact &&
        (await inboxContacts().findOneAndUpdate(
          { _id: contact._id },
          { $set: set },
          { returnDocument: 'after' },
        ))

      return doc ? contactView(doc) : null
    },

    /** Deletes one conversation here; WhatsApp and the phone keep theirs. */
    async forget(botId: string, contactId: string): Promise<boolean> {
      const contact = await contactDoc(botId, contactId)

      if (!contact) return false
      await inboxContacts().deleteOne({ _id: contact._id })
      await inboxMessages().deleteMany({ contactId: contact._id })

      return true
    },

    /**
     * Retires the bot's inbox and deletes its data; a crash halfway is finished by the sweep.
     * With `upTo`, only an inbox begun by that number generation or earlier.
     */
    async wipe(botId: string, upTo?: number): Promise<void> {
      const now = new Date()

      if (upTo === undefined) await markWiped(botId, now)
      await retireInbox(botId, now, { upTo })
    },

    cleanRetired,

    /**
     * The sweep's upkeep for one bot: re-seals what a rotated key still seals, then deletes
     * messages older than the bot's retention and unmarked contacts left empty and untouched.
     */
    async expire(botId: string, retentionDays: number, now: Date): Promise<void> {
      const cut = new Date(now.getTime() - retentionDays * 86_400_000)

      await rekeyInbox(keys(), botId)
      const inbox = await liveInbox(keys(), botId, false)

      if (!inbox) return
      await inboxMessages().deleteMany({ inboxId: inbox.id, receivedAt: { $lt: cut } })
      for await (const contact of inboxContacts().find(
        { inboxId: inbox.id, marked: false, touchedAt: { $lt: cut } },
        { projection: { _id: 1 } },
      )) {
        await dropIfEmpty(contact._id, cut)
      }
    },
  }
}

export type Inbox = ReturnType<typeof mongoInbox>
