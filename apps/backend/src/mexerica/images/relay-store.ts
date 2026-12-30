// What sending a Bot's own requests keeps: the passes given out, by their hash alone, with the
// batch each one waits for; and the requests fal.ai took, so only the Bot that sent one can ask about it.
import { MongoServerError } from 'mongodb'

import { db } from '@/lib/db'

/** One request of a batch, as its card shows it. The files in it are only counted. */
export type FalBatchItem = {
  digest: string
  endpoint: string
  prompt: string
  settings: { name: string; value: string }[]
  files: number
  /** In millionths of a dollar; null when fal.ai did not say. */
  costMicros: number | null
}

export type FalPass = {
  /** The hash of the pass: the pass itself is never kept. */
  _id: string
  teamId: string
  botId: string
  ownerUserId: string
  /** The message of its owner's that the pass was given for. */
  turnKey: string
  /** What it may send, each once, after the person's yes. */
  digests: string[]
  /** Names the batch on its card, and says nothing of the pass. */
  batchId: string
  state: 'waiting' | 'approved' | 'refused' | 'replaced'
  /** What the script showed of the batch so far. */
  items: FalBatchItem[]
  /** Until when it may be approved; and once approved, used. */
  validUntil: Date
  purgeAt: Date
}

export type FalSent = {
  /** The Bot, the turn and the content: the same content is sent once per message of the owner's. */
  _id: string
  teamId: string
  botId: string
  ownerUserId: string
  /** `owner/app`, where the queue answers about it. */
  app: string
  /** Missing while it is being sent, and for good when nobody knows whether fal.ai took it. */
  requestId?: string
  purgeAt: Date
}

export type FalRelayStore = {
  /** Closes the same Bot's older batch still waiting, unless this pass sends nothing. */
  give(pass: FalPass): Promise<void>
  pass(id: string, now: Date): Promise<FalPass | null>
  /** Adds one request to a batch still waiting; the same one is added once. */
  show(id: string, item: FalBatchItem): Promise<void>
  batch(batchId: string): Promise<FalPass | null>
  /** Null when it was already decided, or expired. */
  decide(
    batchId: string,
    state: 'approved' | 'refused',
    now: Date,
    also?: Pick<FalPass, 'validUntil'>,
  ): Promise<FalPass | null>
  /** False when it was already sent, or may have been. */
  begin(sent: FalSent): Promise<boolean>
  /** Forgets one that surely was not accepted. */
  unsent(id: string): Promise<void>
  accepted(id: string, requestId: string): Promise<void>
  sent(botId: string, requestId: string): Promise<FalSent | null>
}

export const falPassCollection = () => db().collection<FalPass>('mexerica_fal_passes')
export const falRequestCollection = () => db().collection<FalSent>('mexerica_fal_requests')

let indexed: Promise<unknown> | undefined

const ready = () => {
  indexed ??= Promise.all([
    falPassCollection().createIndex({ purgeAt: 1 }, { expireAfterSeconds: 0 }),
    falPassCollection().createIndex({ batchId: 1 }),
    falPassCollection().createIndex({ botId: 1, state: 1 }),
    falRequestCollection().createIndex({ purgeAt: 1 }, { expireAfterSeconds: 0 }),
    falRequestCollection().createIndex({ botId: 1, requestId: 1 }),
  ]).catch((error: unknown) => {
    indexed = undefined
    throw error
  })

  return indexed
}

export const mongoFalRelayStore = (): FalRelayStore => ({
  async give(pass) {
    await ready()
    await falPassCollection().insertOne(pass)
    if (pass.digests.length)
      await falPassCollection().updateMany(
        {
          botId: pass.botId,
          state: 'waiting',
          $or: [
            { validUntil: { $lt: pass.validUntil } },
            { validUntil: pass.validUntil, batchId: { $lt: pass.batchId } },
          ],
        },
        { $set: { state: 'replaced' } },
      )
  },
  pass: (id, now) => falPassCollection().findOne({ _id: id, validUntil: { $gt: now } }),
  async show(id, item) {
    await falPassCollection().updateOne(
      { _id: id, state: 'waiting', 'items.digest': { $ne: item.digest } },
      { $push: { items: item } },
    )
  },
  batch: (batchId) => falPassCollection().findOne({ batchId }),
  decide: (batchId, state, now, also) =>
    falPassCollection().findOneAndUpdate(
      { batchId, state: 'waiting', validUntil: { $gt: now } },
      { $set: { state, ...also } },
      { returnDocument: 'after' },
    ),
  async begin(sent) {
    await ready()
    try {
      await falRequestCollection().insertOne(sent)

      return true
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11000) return false
      throw error
    }
  },
  async unsent(id) {
    await falRequestCollection().deleteOne({ _id: id, requestId: { $exists: false } })
  },
  async accepted(id, requestId) {
    await falRequestCollection().updateOne({ _id: id }, { $set: { requestId } })
  },
  sent: (botId, requestId) => falRequestCollection().findOne({ botId, requestId }),
})
