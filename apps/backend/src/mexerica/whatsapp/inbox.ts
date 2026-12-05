import { ObjectId } from 'mongodb'

import {
  contactContext,
  contactKey,
  inboxContacts,
  inboxMessages,
  isDuplicate,
  MAX_KEPT_TEXT,
  messageContext,
  open,
  PAGE_LIMIT,
  parseObjectId,
  readyInbox,
} from './inbox-docs'
import { sealSessionValue } from './session-crypto'
import { maskNumber } from './settings'

import type {
  ContactDoc,
  ContactSecret,
  ContactView,
  InboxIncoming,
  MessageSecret,
  MessageView,
} from './inbox-docs'
import type { SessionSealKeys } from './session-crypto'

export { inboxContacts, inboxMessages } from './inbox-docs'
export type { ContactView, InboxIncoming, MessageView } from './inbox-docs'

/**
 * The bot's WhatsApp inbox: who wrote (one contact per chat) and what arrived, kept on this server
 * only for the bot's retention period. The chat address, names and text are sealed with the
 * session key; a contact is found by a keyed hash of its address, so the database alone never
 * shows a phone number. The apps address a contact by its id and only see a masked number.
 */
export function mongoInbox(keys: () => SessionSealKeys) {
  const contactView = (doc: ContactDoc): ContactView => {
    const secret = open<ContactSecret>(keys(), contactContext(doc.botId), doc.sealed)

    return {
      id: doc._id.toHexString(),
      name: secret?.name ?? null,
      maskedNumber: secret?.chat.endsWith('@s.whatsapp.net') ? maskNumber(secret.chat) : null,
      group: doc.group,
      marked: doc.marked,
      unread: doc.unread,
      lastAt: doc.lastAt.toISOString(),
    }
  }

  /** The chat's contact, created on first sight; an id under the previous key moves to the current. */
  const contactOf = async (botId: string, message: InboxIncoming, now: Date) => {
    const sealKeys = keys()
    const key = contactKey(sealKeys.current.key, botId, message.chat)

    if (sealKeys.previous) {
      const old = contactKey(sealKeys.previous.key, botId, message.chat)

      await inboxContacts()
        .updateOne({ botId, key: old }, { $set: { key } })
        .catch((error: unknown) => {
          if (!isDuplicate(error)) throw error
        })
    }
    const name = !message.fromMe && !message.group ? message.pushName : undefined
    const seal = (secret: ContactSecret) =>
      sealSessionValue(sealKeys, contactContext(botId), JSON.stringify(secret))

    for (let attempt = 0; ; attempt++) {
      try {
        const doc = await inboxContacts().findOneAndUpdate(
          { botId, key },
          {
            $setOnInsert: {
              _id: new ObjectId(),
              botId,
              key,
              group: message.group,
              marked: false,
              unread: 0,
              lastAt: now,
              createdAt: now,
              ...(name ? {} : { sealed: seal({ chat: message.chat }) }),
            },
            ...(name ? { $set: { sealed: seal({ chat: message.chat, name }) } } : {}),
          },
          { upsert: true, returnDocument: 'after' },
        )

        if (doc) return doc
      } catch (error) {
        if (!isDuplicate(error) || attempt > 2) throw error
      }
    }
  }

  return {
    /**
     * Keeps one message. Every server copy hears every bridge event: only the copy whose insert
     * won counts it, so a message is stored and counted once. False for a repeat.
     */
    async receive(botId: string, message: InboxIncoming, now: Date): Promise<boolean> {
      await readyInbox()
      const contact = await contactOf(botId, message, now)
      const text = message.kind === 'text' ? message.text?.slice(0, MAX_KEPT_TEXT) : undefined
      const secret: MessageSecret = {
        ...(text !== undefined ? { text } : {}),
        ...(message.group ? { sender: message.sender } : {}),
        ...(message.group && message.pushName ? { senderName: message.pushName } : {}),
      }
      const at = new Date(Math.min(message.timestamp * 1000, now.getTime()))

      try {
        await inboxMessages().insertOne({
          _id: new ObjectId(),
          botId,
          contactId: contact._id,
          waId: message.id,
          fromMe: message.fromMe,
          kind: message.kind,
          sealed: Object.keys(secret).length
            ? sealSessionValue(keys(), messageContext(botId, message.id), JSON.stringify(secret))
            : null,
          at,
          receivedAt: now,
        })
      } catch (error) {
        if (isDuplicate(error)) return false
        throw error
      }
      await inboxContacts().updateOne(
        { _id: contact._id },
        { $max: { lastAt: at }, ...(message.fromMe ? {} : { $inc: { unread: 1 } }) },
      )

      return true
    },

    async contacts(botId: string, before?: Date): Promise<ContactView[]> {
      const docs = await inboxContacts()
        .find({ botId, ...(before ? { lastAt: { $lt: before } } : {}) })
        .sort({ lastAt: -1 })
        .limit(PAGE_LIMIT)
        .toArray()

      return docs.map(contactView)
    },

    async contact(botId: string, contactId: string): Promise<ContactView | null> {
      const _id = parseObjectId(contactId)
      const doc = _id && (await inboxContacts().findOne({ _id, botId }))

      return doc ? contactView(doc) : null
    },

    /** Newest first; null when the contact is not this bot's. */
    async messages(botId: string, contactId: string, before?: Date): Promise<MessageView[] | null> {
      const _id = parseObjectId(contactId)

      if (!_id || !(await inboxContacts().findOne({ _id, botId }, { projection: { _id: 1 } }))) {
        return null
      }
      const docs = await inboxMessages()
        .find({ botId, contactId: _id, ...(before ? { at: { $lt: before } } : {}) })
        .sort({ at: -1 })
        .limit(PAGE_LIMIT)
        .toArray()

      return docs.map((doc) => {
        const secret = open<MessageSecret>(keys(), messageContext(botId, doc.waId), doc.sealed)

        return {
          id: doc._id.toHexString(),
          fromMe: doc.fromMe,
          kind: doc.kind,
          text: secret?.text ?? null,
          senderName: secret?.senderName ?? null,
          at: doc.at.toISOString(),
        }
      })
    },

    async update(
      botId: string,
      contactId: string,
      patch: { marked?: boolean; read?: true },
    ): Promise<ContactView | null> {
      const _id = parseObjectId(contactId)
      const set = {
        ...(patch.marked !== undefined ? { marked: patch.marked } : {}),
        ...(patch.read ? { unread: 0 } : {}),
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
     * Deletes what passed the bot's retention: messages received before the cut, and contacts not
     * marked that have no message left. A marked contact stays, empty, until unmarked.
     */
    async expire(botId: string, retentionDays: number, now: Date): Promise<void> {
      const cut = new Date(now.getTime() - retentionDays * 86_400_000)

      await inboxMessages().deleteMany({ botId, receivedAt: { $lt: cut } })
      for await (const contact of inboxContacts().find(
        { botId, marked: false, lastAt: { $lt: cut } },
        { projection: { _id: 1 } },
      )) {
        const left = await inboxMessages().findOne(
          { botId, contactId: contact._id },
          { projection: { _id: 1 } },
        )

        if (!left) await inboxContacts().deleteOne({ _id: contact._id, marked: false })
      }
    },
  }
}

export type Inbox = ReturnType<typeof mongoInbox>
