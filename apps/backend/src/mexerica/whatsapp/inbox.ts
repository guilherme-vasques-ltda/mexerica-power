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
  readyInbox,
  renameContact,
} from './inbox-docs'
import { rekeyInbox } from './inbox-rekey'
import { sealSessionValue } from './session-crypto'
import { maskNumber } from './settings'

import type {
  ContactDoc,
  ContactSecret,
  ContactView,
  Cursor,
  InboxIncoming,
  MessageSecret,
  MessageView,
} from './inbox-docs'
import type { SessionSealKeys } from './session-crypto'

export { inboxContacts, inboxMessages, parseCursor } from './inbox-docs'
export type { ContactView, InboxIncoming, MessageView } from './inbox-docs'

/**
 * The bot's WhatsApp inbox: who wrote (one contact per chat) and what arrived, kept on this server
 * only for the bot's retention period. The chat address, names and text are sealed with the
 * session key, each value tied to its contact; a contact is found by a keyed hash of its address,
 * so the database alone never shows a phone number. The apps address a contact by its id and only
 * see a masked number.
 */
export function mongoInbox(keys: () => SessionSealKeys) {
  const unreadOf = (doc: ContactDoc) =>
    inboxMessages().countDocuments({
      botId: doc.botId,
      contactId: doc._id,
      fromMe: false,
      ...(doc.readAt ? { receivedAt: { $gt: doc.readAt } } : {}),
    })
  const contactView = async (doc: ContactDoc): Promise<ContactView> => {
    const secret = open<ContactSecret>(keys(), contactContext(doc.botId, doc._id), doc.sealed)

    return {
      id: doc._id.toHexString(),
      name: secret?.name ?? null,
      maskedNumber: secret?.chat.endsWith('@s.whatsapp.net') ? maskNumber(secret.chat) : null,
      group: doc.group,
      marked: doc.marked,
      unread: await unreadOf(doc),
      lastAt: doc.lastAt.toISOString(),
    }
  }

  /**
   * The chat's contact, created on first sight and touched now, before its message is stored:
   * retention never deletes a contact a message is arriving for. During a key rotation the
   * contact may still carry the previous key's hash; the sweep moves it.
   */
  const contactOf = async (botId: string, message: InboxIncoming, at: Date, now: Date) => {
    const sealKeys = keys()
    const key = contactKey(sealKeys.current.key, botId, message.chat)
    const hashes = [key]

    if (sealKeys.previous) hashes.push(contactKey(sealKeys.previous.key, botId, message.chat))
    const touch = { $max: { lastAt: at }, $set: { touchedAt: now } }

    for (const hash of hashes) {
      const existing = await inboxContacts().findOneAndUpdate({ botId, key: hash }, touch, {
        returnDocument: 'after',
      })

      if (existing) return existing
    }
    const _id = new ObjectId()

    try {
      const created = await inboxContacts().findOneAndUpdate(
        { botId, key },
        {
          ...touch,
          $setOnInsert: {
            _id,
            botId,
            key,
            keyId: sealKeys.current.id,
            sealed: sealSessionValue(
              sealKeys,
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

      if (created) return created
    } catch (error) {
      if (!isDuplicate(error)) throw error
    }
    const raced = await inboxContacts().findOne({ botId, key })

    if (!raced) throw new Error('contact vanished while being created')

    return raced
  }

  /** Deletes an unmarked contact with no message left that nothing touched since `before`. */
  const dropIfEmpty = async (contactId: ObjectId, before: Date) => {
    if (await inboxMessages().findOne({ contactId }, { projection: { _id: 1 } })) return
    await inboxContacts().deleteOne({ _id: contactId, marked: false, touchedAt: { $lte: before } })
  }

  return {
    /**
     * Keeps one message, once: every server copy hears every bridge event and the message id is
     * unique per bot. `stillLive` is asked again after the write; when the number went away
     * meanwhile, what this call wrote is taken back, so a late delivery never outlives a wipe.
     */
    async receive(
      botId: string,
      message: InboxIncoming,
      now: Date,
      stillLive: () => Promise<boolean> = async () => true,
    ): Promise<boolean> {
      await readyInbox()
      const at = new Date(Math.min(message.timestamp * 1000, now.getTime()))
      const contact = await contactOf(botId, message, at, now)
      const text = message.kind === 'text' ? message.text?.slice(0, MAX_KEPT_TEXT) : undefined
      const secret: MessageSecret = {
        ...(text !== undefined ? { text } : {}),
        ...(message.group ? { sender: message.sender } : {}),
        ...(message.group && message.pushName ? { senderName: message.pushName } : {}),
      }
      const _id = new ObjectId()

      try {
        await inboxMessages().insertOne({
          _id,
          botId,
          contactId: contact._id,
          waId: message.id,
          fromMe: message.fromMe,
          kind: message.kind,
          sealed: Object.keys(secret).length
            ? sealSessionValue(
                keys(),
                messageContext(botId, contact._id, message.id),
                JSON.stringify(secret),
              )
            : null,
          at,
          receivedAt: now,
        })
      } catch (error) {
        if (isDuplicate(error)) return false
        throw error
      }
      if (!(await stillLive())) {
        await inboxMessages().deleteOne({ _id })
        await dropIfEmpty(contact._id, now)

        return false
      }
      await renameContact(keys(), contact, message)

      return true
    },

    async contacts(botId: string, cursor?: Cursor) {
      const docs = await inboxContacts()
        .find({ botId, ...afterCursor('lastAt', cursor) })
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
      const _id = parseObjectId(contactId)
      const doc = _id && (await inboxContacts().findOne({ _id, botId }))

      return doc ? contactView(doc) : null
    },

    /** Newest first; null when the contact is not this bot's. */
    async messages(botId: string, contactId: string, cursor?: Cursor) {
      const _id = parseObjectId(contactId)

      if (!_id || !(await inboxContacts().findOne({ _id, botId }, { projection: { _id: 1 } }))) {
        return null
      }
      const docs = await inboxMessages()
        .find({ botId, contactId: _id, ...afterCursor('at', cursor) })
        .sort({ at: -1, _id: -1 })
        .limit(PAGE_LIMIT)
        .toArray()
      const last = docs.length === PAGE_LIMIT ? docs.at(-1) : undefined
      const messages = docs.map((doc): MessageView => {
        const context = messageContext(botId, _id, doc.waId)
        const secret = open<MessageSecret>(keys(), context, doc.sealed)

        return {
          id: doc._id.toHexString(),
          fromMe: doc.fromMe,
          kind: doc.kind,
          text: secret?.text ?? null,
          senderName: secret?.senderName ?? null,
          at: doc.at.toISOString(),
        }
      })

      return { messages, next: last ? cursorOf(last.at, last._id) : null }
    },

    async update(
      botId: string,
      contactId: string,
      patch: { marked?: boolean; read?: true },
      now = new Date(),
    ): Promise<ContactView | null> {
      const _id = parseObjectId(contactId)
      const set = {
        ...(patch.marked !== undefined ? { marked: patch.marked } : {}),
        ...(patch.read ? { readAt: now } : {}),
      }
      const doc =
        _id &&
        (await inboxContacts().findOneAndUpdate(
          { _id, botId },
          { $set: set },
          { returnDocument: 'after' },
        ))

      return doc ? contactView(doc) : null
    },

    /** Deletes one conversation here; WhatsApp and the phone keep theirs. */
    async forget(botId: string, contactId: string): Promise<boolean> {
      const _id = parseObjectId(contactId)

      if (!_id) return false
      const { deletedCount } = await inboxContacts().deleteOne({ _id, botId })

      await inboxMessages().deleteMany({ botId, contactId: _id })

      return deletedCount > 0
    },

    async wipe(botId: string): Promise<void> {
      await inboxMessages().deleteMany({ botId })
      await inboxContacts().deleteMany({ botId })
    },

    /**
     * The sweep's upkeep: moves what a rotated key still seals to the current key, then deletes
     * messages older than the bot's retention and unmarked contacts left empty and untouched.
     */
    async expire(botId: string, retentionDays: number, now: Date): Promise<void> {
      const cut = new Date(now.getTime() - retentionDays * 86_400_000)

      await rekeyInbox(keys(), botId)
      await inboxMessages().deleteMany({ botId, receivedAt: { $lt: cut } })
      for await (const contact of inboxContacts().find(
        { botId, marked: false, touchedAt: { $lt: cut } },
        { projection: { _id: 1 } },
      )) {
        await dropIfEmpty(contact._id, cut)
      }
    },
  }
}

export type Inbox = ReturnType<typeof mongoInbox>
