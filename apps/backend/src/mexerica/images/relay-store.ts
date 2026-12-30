// What sending a Bot's own requests keeps: the passes given out, by their hash alone, and the
// requests fal.ai took, so only the Bot that sent one can ask about it.
import { MongoServerError } from 'mongodb'

import { db } from '@/lib/db'

export type FalPass = {
  /** The hash of the pass: the pass itself is never kept. */
  _id: string
  teamId: string
  botId: string
  ownerUserId: string
  /** The message of its owner's that the pass was given for. */
  turnKey: string
  /** What it may send, each once. */
  digests: string[]
  expiresAt: Date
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
  give(pass: FalPass): Promise<void>
  pass(id: string, now: Date): Promise<FalPass | null>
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
    falPassCollection().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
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
  },
  pass: (id, now) => falPassCollection().findOne({ _id: id, expiresAt: { $gt: now } }),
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
