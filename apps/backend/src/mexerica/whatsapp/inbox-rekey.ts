import {
  contactContext,
  contactKey,
  inboxContacts,
  inboxMessages,
  isDuplicate,
  messageContext,
  open,
} from './inbox-docs'
import { sealSessionValue } from './session-crypto'

import type { ContactSecret, MessageDoc } from './inbox-docs'
import type { SessionSealKeys } from './session-crypto'
import type { ObjectId } from 'mongodb'

/** Re-seals one message under the current key and, when given, its new contact. */
async function reseal(keys: SessionSealKeys, message: MessageDoc, to = message.contactId) {
  const from = messageContext(message.botId, message.contactId, message.waId)
  const plain = message.sealed && open<unknown>(keys, from, message.sealed)

  if (message.sealed && plain === null) return
  await inboxMessages().updateOne(
    { _id: message._id, contactId: message.contactId },
    {
      $set: {
        contactId: to,
        sealed:
          plain === null
            ? null
            : sealSessionValue(
                keys,
                messageContext(message.botId, to, message.waId),
                JSON.stringify(plain),
              ),
      },
    },
  )
}

async function merge(keys: SessionSealKeys, from: ObjectId, into: ObjectId) {
  for await (const message of inboxMessages().find({ contactId: from })) {
    await reseal(keys, message, into)
  }
}

/**
 * After a key rotation, moves a bot's inbox to the current key: each contact gets the new hash
 * of its address and is re-sealed, and messages still sealed with the old key are re-sealed.
 * When another copy already created the contact under the new hash, the two become one: the
 * messages move over and a mark is kept. Run by the sweep while `_PREVIOUS` is still set; what
 * neither key opens is left alone.
 */
export async function rekeyInbox(keys: SessionSealKeys, botId: string): Promise<void> {
  const current = keys.current.id

  for await (const contact of inboxContacts().find({ botId, keyId: { $ne: current } })) {
    const context = contactContext(botId, contact._id)
    const secret = open<ContactSecret>(keys, context, contact.sealed)

    if (!secret) continue
    const key = contactKey(keys.current.key, botId, secret.chat)
    const twin = await inboxContacts().findOne({ botId, key, _id: { $ne: contact._id } })

    if (twin) {
      await merge(keys, contact._id, twin._id)
      await inboxContacts().updateOne(
        { _id: twin._id },
        {
          $max: { lastAt: contact.lastAt, touchedAt: contact.touchedAt },
          ...(contact.marked ? { $set: { marked: true } } : {}),
        },
      )
      await inboxContacts().deleteOne({ _id: contact._id })
      continue
    }
    await inboxContacts()
      .updateOne(
        { _id: contact._id, keyId: contact.keyId },
        {
          $set: {
            key,
            keyId: current,
            sealed: sealSessionValue(keys, context, JSON.stringify(secret)),
          },
        },
      )
      .catch((error: unknown) => {
        if (!isDuplicate(error)) throw error
      })
  }
  for await (const message of inboxMessages().find({
    botId,
    sealed: { $ne: null },
    'sealed.keyId': { $ne: current },
  })) {
    await reseal(keys, message)
  }
}
