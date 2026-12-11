import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'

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
import type { SealedValue, SessionSealKeys } from './session-crypto'

/** A bot's live inbox and its opened hash key. */
export type LiveInbox = { id: ObjectId; key: Buffer }

/** How long a cleaned retired inbox is kept, so a delivery that raced the wipe is still caught. */
const RETIRED_KEPT_MS = 86_400_000

type FloorDoc = { _id: string; floor: number; wipedAt?: Date }

/** The lowest number generation an inbox of the bot may still belong to; raised by a removal. */
export const inboxFloors = () => db().collection<FloorDoc>('mexerica_whatsapp_inbox_floors')

async function floorOf(botId: string): Promise<number> {
  return (await inboxFloors().findOne({ _id: botId }))?.floor ?? 0
}

/** Retires a live inbox from below the floor; true when it was (so it is not used). */
async function belowFloor(inbox: InboxDoc): Promise<boolean> {
  if (inbox.generation >= (await floorOf(inbox.botId))) return false
  await retireInbox(inbox.botId, new Date(), { only: inbox._id })

  return true
}

/**
 * The bot's live inbox, created on first use when `create`; null when none or its key is lost.
 * An inbox of a generation a removal already passed is never used, and never created: one that
 * a delivery created while the removal ran is retired here, after it was written. A writer from a
 * generation older than the inbox, or below the floor, is refused before it writes anything.
 */
export async function liveInbox(
  keys: SessionSealKeys,
  botId: string,
  create: false | { generation: number },
): Promise<LiveInbox | null> {
  await readyInbox()
  // A writer of an older generation than the inbox, or one a removal passed, gets nothing.
  const tooOld = async (doc: InboxDoc) =>
    create !== false &&
    (create.generation < doc.generation || create.generation < (await floorOf(botId)))
  const opened = async (doc: InboxDoc | null) => {
    if (!doc || (await belowFloor(doc)) || (await tooOld(doc))) return null
    const key = openInboxKey(keys, doc)

    return key ? { id: doc._id, key } : null
  }
  const found = await inboxes().findOne({ botId, retired: false })

  if (found && !(await belowFloor(found))) return opened(found)
  if (!create || create.generation < (await floorOf(botId))) return null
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
 * Retires the bot's live inbox in one write, then deletes its data. With `upTo` (a number's
 * removal), first raises the bot's floor past that generation, so no inbox of it is used or
 * created again, then retires only an inbox begun by that generation or earlier: a late removal
 * never reaches the inbox of the bot's next life, which starts on a later generation. When this
 * stops halfway, `cleanRetired` finishes it.
 */
export async function retireInbox(
  botId: string,
  now: Date,
  scope: { upTo?: number; only?: ObjectId } = {},
): Promise<void> {
  const { upTo, only } = scope

  if (upTo !== undefined) {
    await inboxFloors().updateOne({ _id: botId }, { $max: { floor: upTo + 1 } }, { upsert: true })
  }
  const retired = await inboxes().findOneAndUpdate(
    {
      botId,
      retired: false,
      ...(upTo === undefined ? {} : { generation: { $lte: upTo } }),
      ...(only ? { _id: only } : {}),
    },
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

/** The transcript of a received message opens only as that message's transcript. */
export const transcriptContext = (botId: string, contactId: ObjectId, waId: string) =>
  `${messageContext(botId, contactId, waId)}:transcript`

/**
 * After a session key rotation, re-seals what the previous key still seals: the inbox's own hash
 * key (whose value does not change, so no contact moves), each contact and each message. Run by
 * the sweep while `_PREVIOUS` is still set; what neither key opens is left alone.
 */
export async function rekeyInbox(keys: SessionSealKeys, botId: string): Promise<void> {
  const current = keys.current.id
  const inbox = await inboxes().findOne({ botId, retired: false, 'key.keyId': { $ne: current } })

  if (inbox?.key) {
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
  await rekeyTranscripts(keys, botId)
}

async function rekeyTranscripts(keys: SessionSealKeys, botId: string): Promise<void> {
  const current = keys.current.id

  for await (const message of inboxMessages().find({
    botId,
    'transcript.sealed.keyId': { $exists: true, $ne: current },
  } as never)) {
    const sealed = (message as { transcript?: { sealed?: SealedValue } }).transcript?.sealed
    const context = transcriptContext(botId, message.contactId, message.waId)
    const secret = open<unknown>(keys, context, sealed ?? null)

    if (secret === null) continue
    await inboxMessages().updateOne(
      { _id: message._id, 'transcript.sealed': sealed } as never,
      {
        $set: { 'transcript.sealed': sealSessionValue(keys, context, JSON.stringify(secret)) },
      } as never,
    )
  }
}
