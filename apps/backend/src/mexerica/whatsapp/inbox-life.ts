import { ObjectId } from 'mongodb'

import {
  contactContext,
  inboxContacts,
  inboxes,
  inboxKeyContext,
  inboxMessages,
  isDuplicate,
  messageContext,
  newInboxKey,
  open,
  openInboxKey,
  readyInbox,
} from './inbox-docs'
import { openSessionValue, sealSessionValue } from './session-crypto'

import type { InboxDoc } from './inbox-docs'
import type { SessionSealKeys } from './session-crypto'

/** A bot's live inbox and its opened hash key. */
export type LiveInbox = { id: ObjectId; key: Buffer }

/** How long a cleaned retired inbox is kept, so a delivery that raced the wipe is still caught. */
const RETIRED_KEPT_MS = 86_400_000

/** The bot's live inbox, created on first use when `create`; null when none or its key is lost. */
export async function liveInbox(
  keys: SessionSealKeys,
  botId: string,
  create: false | { generation: number },
): Promise<LiveInbox | null> {
  await readyInbox()
  const opened = (doc: InboxDoc | null) => {
    const key = doc && openInboxKey(keys, doc)

    return doc && key ? { id: doc._id, key } : null
  }
  const found = await inboxes().findOne({ botId, retired: false })

  if (found || !create) return opened(found)
  const _id = new ObjectId()

  try {
    await inboxes().insertOne({
      _id,
      botId,
      generation: create.generation,
      key: newInboxKey(keys, _id),
      retired: false,
      retiredAt: null,
      cleanedAt: null,
      createdAt: new Date(),
    })
  } catch (error) {
    if (!isDuplicate(error)) throw error
  }

  return opened(await inboxes().findOne({ botId, retired: false }))
}

export async function inboxIsLive(inboxId: ObjectId): Promise<boolean> {
  return Boolean(
    await inboxes().findOne({ _id: inboxId, retired: false }, { projection: { _id: 1 } }),
  )
}

async function clean(inboxId: ObjectId): Promise<void> {
  await inboxMessages().deleteMany({ inboxId })
  await inboxContacts().deleteMany({ inboxId })
}

/**
 * Retires the bot's live inbox in one write, then deletes its data. With `upTo`, only an inbox
 * begun by that generation or earlier: a late removal of a number never reaches the inbox of the
 * bot's next life, which starts on a later generation. When this stops halfway, `cleanRetired`
 * finishes it; the bot's next inbox is a new one and is never touched.
 */
export async function retireInbox(botId: string, now: Date, upTo?: number): Promise<void> {
  const retired = await inboxes().findOneAndUpdate(
    { botId, retired: false, ...(upTo === undefined ? {} : { generation: { $lte: upTo } }) },
    { $set: { retired: true, retiredAt: now } },
  )

  if (!retired) return
  await clean(retired._id)
  await inboxes().updateOne({ _id: retired._id }, { $set: { cleanedAt: now } })
}

/**
 * Deletes the data of every retired inbox again, catching a crash or a raced delivery. A
 * retired inbox's record goes only in the same pass that cleaned it, a day after retiring.
 */
export async function cleanRetired(now: Date): Promise<void> {
  for await (const inbox of inboxes().find({ retired: true })) {
    await clean(inbox._id)
    if ((inbox.retiredAt?.getTime() ?? 0) < now.getTime() - RETIRED_KEPT_MS) {
      await inboxes().deleteOne({ _id: inbox._id })
    } else {
      await inboxes().updateOne({ _id: inbox._id }, { $set: { cleanedAt: now } })
    }
  }
}

/**
 * After a session key rotation, re-seals what the previous key still seals: the inbox's own hash
 * key (whose value does not change, so no contact moves), each contact and each message. Run by
 * the sweep while `_PREVIOUS` is still set; what neither key opens is left alone.
 */
export async function rekeyInbox(keys: SessionSealKeys, botId: string): Promise<void> {
  const current = keys.current.id
  const inbox = await inboxes().findOne({ botId, retired: false, 'key.keyId': { $ne: current } })

  if (inbox) {
    const context = inboxKeyContext(inbox._id)
    const plain = openSessionValue(keys, context, inbox.key).plaintext

    await inboxes().updateOne(
      { _id: inbox._id, key: inbox.key },
      { $set: { key: sealSessionValue(keys, context, plain) } },
    )
  }
  for await (const contact of inboxContacts().find({ botId, 'sealed.keyId': { $ne: current } })) {
    const context = contactContext(botId, contact._id)
    const secret = open<unknown>(keys, context, contact.sealed)

    if (secret === null) continue
    await inboxContacts().updateOne(
      { _id: contact._id, sealed: contact.sealed },
      { $set: { sealed: sealSessionValue(keys, context, JSON.stringify(secret)) } },
    )
  }
  for await (const message of inboxMessages().find({
    botId,
    sealed: { $ne: null },
    'sealed.keyId': { $ne: current },
  })) {
    const context = messageContext(botId, message.contactId, message.waId)
    const secret = open<unknown>(keys, context, message.sealed)

    if (secret === null) continue
    await inboxMessages().updateOne(
      { _id: message._id, sealed: message.sealed },
      { $set: { sealed: sealSessionValue(keys, context, JSON.stringify(secret)) } },
    )
  }
}
