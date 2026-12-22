import { ObjectId } from 'mongodb'

import {
  inboxContacts,
  inboxMessages,
  isDuplicate,
  MAX_KEPT_TEXT,
  messageContext,
  parseObjectId,
} from './inbox-docs'
import { inboxIsLive, liveInbox } from './inbox-life'
import { sealSessionValue } from './session-crypto'

import type { MessageSecret } from './inbox-docs'
import type { SessionSealKeys } from './session-crypto'
import type { MessageMedia } from './transcript-field'

/** A reply the bot sent: the bridge's id, or none when it never confirmed it went out. */
export type SentReply = {
  id?: string
  text: string
  /** Of a file sent; only the bot computer's inbox sends any. */
  media?: MessageMedia
  at: Date
  /** Asked again after the write: the number is still the one the reply went out on. */
  stillLive: () => Promise<boolean>
}

/**
 * Keeps the bot's reply in the chat it answered, sealed and kept like the messages that arrive.
 * It goes only into that very contact of the bot's live inbox, never creating one: a chat or an
 * inbox the owner deleted while the reply was on its way stays deleted, and a write that lands
 * after such a deletion is taken back. An unconfirmed reply gets an id of its own and says so.
 */
export async function keepSentReply(
  keys: SessionSealKeys,
  botId: string,
  contactId: string,
  sent: SentReply,
): Promise<boolean> {
  const _id = parseObjectId(contactId)
  const inbox = _id && (await liveInbox(keys, botId, false))
  const contact = inbox && (await inboxContacts().findOne({ _id, inboxId: inbox.id, botId }))

  if (!contact) return false
  const waId = sent.id ?? `unconfirmed-${new ObjectId().toHexString()}`
  const messageId = new ObjectId()
  const now = new Date()

  try {
    await inboxMessages().insertOne({
      _id: messageId,
      inboxId: contact.inboxId,
      botId,
      contactId: contact._id,
      waId,
      fromMe: true,
      by: 'bot',
      ...(sent.id ? {} : { delivery: 'unknown' as const }),
      kind: 'text',
      sealed: sealSessionValue(
        keys,
        messageContext(botId, contact._id, waId),
        JSON.stringify({ text: sent.text.slice(0, MAX_KEPT_TEXT) } satisfies MessageSecret),
      ),
      at: sent.at,
      receivedAt: now,
    })
  } catch (error) {
    if (!isDuplicate(error)) throw error
    // The phone's echo of this reply came first: it is still the bot's.
    await inboxMessages().updateOne(
      { contactId: contact._id, fromMe: true, waId },
      { $set: { by: 'bot' } },
    )

    return false
  }
  const kept =
    (await sent.stillLive()) &&
    (await inboxIsLive(contact.inboxId)) &&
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
}
