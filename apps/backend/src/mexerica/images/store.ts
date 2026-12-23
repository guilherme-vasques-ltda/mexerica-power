// Where image creation keeps its state, in collections of Mexerica's own: each person's sealed key,
// the Bots they let in, each order and how many images a Bot sent per day. Every step of an order is
// one conditional write, so two confirmations or two servers never send the same order twice.
import { randomUUID } from 'node:crypto'

import { MongoServerError, ObjectId } from 'mongodb'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { accountDeletionRequested, mongoVoiceKeyStore } from '@/mexerica/voice/key-store'

import type { ImageChoiceStore, ImageOrder, ImageOrderStore, ImageUsageStore } from './types'
import type { StorageBot } from '@/mexerica/bot-storage/bots'
import type { voiceKeyCollection } from '@/mexerica/voice/key-store'

type ChoiceDoc = { _id: string; bots: string[]; updatedAt: Date }
type UsageDoc = {
  /** `${botId}:${day}`. */
  _id: string
  teamId: string
  payerUserId: string
  count: number
  expiresAt: Date
}

const DAY_MS = 24 * 60 * 60 * 1000

/** An order, with its text, goes this long after it was asked for; its file stays in the Bot's files. */
export const ORDER_KEPT_MS = 90 * DAY_MS
const USAGE_KEPT_MS = 2 * DAY_MS
/** Bots one person may let in. */
const IMAGE_BOTS_MAX = 500
const DUE_AT_ONCE = 50

type KeyCollection = ReturnType<typeof voiceKeyCollection>

export const imageKeyCollection = (): KeyCollection => db().collection('mexerica_image_keys')
export const imageChoiceCollection = () => db().collection<ChoiceDoc>('mexerica_image_choices')
export const imageOrderCollection = () => db().collection<ImageOrder>('mexerica_image_orders')
export const imageUsageCollection = () => db().collection<UsageDoc>('mexerica_image_usage')

export const mongoImageKeyStore = () => mongoVoiceKeyStore(imageKeyCollection)

export async function eraseAccountImages(userId: string): Promise<void> {
  await imageKeyCollection().deleteMany({ userId: new ObjectId(userId) })
  await imageChoiceCollection().deleteOne({ _id: userId })
  await imageOrderCollection().deleteMany({ ownerUserId: userId })
  await imageUsageCollection().deleteMany({ payerUserId: userId })
}

const duplicate = (error: unknown) => error instanceof MongoServerError && error.code === 11000

/**
 * What a person saves while their account deletion is asked for never outlives the request. Only
 * that goes here: the deletion itself erases the rest, once it asked fal.ai to stop.
 */
const settler =
  (deletionRequested: typeof accountDeletionRequested) =>
  async (userId: string, undo: () => Promise<unknown>) => {
    if (!(await deletionRequested(userId))) return
    await undo()
    throw new AppError(409, 'account_deletion_pending', 'This account is being deleted')
  }

export function mongoImageChoiceStore(
  deletionRequested = accountDeletionRequested,
): ImageChoiceStore {
  const settled = settler(deletionRequested)
  const bots = async (userId: string) =>
    (await imageChoiceCollection().findOne({ _id: userId }))?.bots ?? []

  return {
    bots,
    async allowBot(userId, botId, allowed) {
      if (!allowed) {
        await imageChoiceCollection().updateOne(
          { _id: userId },
          { $pull: { bots: botId }, $set: { updatedAt: new Date() } },
        )

        return
      }
      const current = await bots(userId)

      if (!current.includes(botId) && current.length >= IMAGE_BOTS_MAX)
        throw new AppError(409, 'image_bots_limit', 'Too many Bots may create images')
      await imageChoiceCollection().updateOne(
        { _id: userId },
        { $addToSet: { bots: botId }, $set: { updatedAt: new Date() } },
        { upsert: true },
      )
      await settled(userId, () => imageChoiceCollection().deleteOne({ _id: userId }))
    },
  }
}

let indexed: Promise<unknown> | undefined

const ready = () => {
  indexed ??= Promise.all([
    imageOrderCollection().createIndex({ sessionId: 1, turnKey: 1 }, { unique: true }),
    imageOrderCollection().createIndex({ state: 1, leaseUntil: 1 }),
    imageOrderCollection().createIndex({ purgeAt: 1 }, { expireAfterSeconds: 0 }),
    imageUsageCollection().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
  ]).catch((error: unknown) => {
    indexed = undefined
    throw error
  })

  return indexed
}

const after = { returnDocument: 'after' } as const

export function mongoImageOrderStore(
  deletionRequested = accountDeletionRequested,
): ImageOrderStore {
  const settled = settler(deletionRequested)
  const orders = imageOrderCollection

  return {
    async create(order) {
      await ready()
      try {
        await orders().insertOne(order)
      } catch (error) {
        if (duplicate(error)) return false
        throw error
      }
      await orders().updateMany(
        {
          botId: order.botId,
          state: 'waiting',
          createdAt: { $lte: order.createdAt },
          _id: { $ne: order._id },
        },
        { $set: { state: 'canceled', problem: 'replaced', updatedAt: order.createdAt } },
      )
      await settled(order.ownerUserId, () => orders().deleteOne({ _id: order._id }))

      return true
    },
    get: (id) => orders().findOne({ _id: id }),
    claim: (id, digest, now, leaseUntil) =>
      orders().findOneAndUpdate(
        { _id: id, digest, state: 'waiting', expiresAt: { $gt: now } },
        { $set: { state: 'sending', sentAt: now, leaseUntil, updatedAt: now } },
        after,
      ),
    accepted: (id, requestId, now) =>
      orders().findOneAndUpdate(
        // A sender paused for long finds its order uncertain; the id settles that doubt.
        { _id: id, state: { $in: ['sending', 'uncertain'] }, requestId: { $exists: false } },
        { $set: { state: 'running', requestId, leaseUntil: now, updatedAt: now } },
        after,
      ),
    end: (id, from, { state, problem, unsent, file }, now, leaseId) =>
      orders().findOneAndUpdate(
        { _id: id, state: { $in: from }, ...(leaseId ? { leaseId } : {}) },
        {
          $set: {
            state,
            updatedAt: now,
            ...(problem ? { problem } : {}),
            ...(file ? { file } : {}),
          },
          $unset: { leaseId: '', leaseUntil: '', ...(unsent ? { sentAt: '' } : {}) },
        },
        after,
      ),
    lease: (id, now, until) =>
      orders().findOneAndUpdate(
        { _id: id, state: 'running', leaseUntil: { $lte: now } },
        { $set: { leaseId: randomUUID(), leaseUntil: until } },
        after,
      ),
    async release(id, leaseId, now) {
      await orders().updateOne(
        { _id: id, state: 'running', leaseId },
        { $set: { leaseUntil: now }, $unset: { leaseId: '' } },
      )
    },
    async saving(id, leaseId, file) {
      const kept = await orders().updateOne(
        { _id: id, state: 'running', leaseId },
        { $set: { file } },
      )

      return kept.matchedCount === 1
    },
    async strand(now) {
      const stranded = await orders().updateMany(
        { state: 'sending', leaseUntil: { $lte: now } },
        { $set: { state: 'uncertain', updatedAt: now }, $unset: { leaseUntil: '' } },
      )

      return stranded.modifiedCount
    },
    async due(now) {
      const rows = await orders()
        .find({ state: 'running', leaseUntil: { $lte: now } }, { projection: { _id: 1 } })
        .sort({ leaseUntil: 1 })
        .limit(DUE_AT_ONCE)
        .toArray()

      return rows.map(({ _id }) => _id)
    },
  }
}

export function mongoImageUsageStore(now: () => Date = () => new Date()): ImageUsageStore {
  const reserve = async (
    bot: StorageBot,
    day: string,
    limit: number,
    again = true,
  ): Promise<boolean> => {
    try {
      await imageUsageCollection().updateOne(
        { _id: `${bot.sessionId}:${day}`, count: { $lt: limit } },
        {
          $inc: { count: 1 },
          $setOnInsert: {
            teamId: bot.teamId,
            payerUserId: bot.userId,
            expiresAt: new Date(now().getTime() + USAGE_KEPT_MS),
          },
        },
        { upsert: true },
      )

      return true
    } catch (error) {
      // The day's row is full, or another first call just added it: then this one may still fit.
      if (!duplicate(error)) throw error

      return again && reserve(bot, day, limit, false)
    }
  }

  return {
    async reserve(bot, day, limit) {
      await ready()

      return reserve(bot, day, limit)
    },
    async release(bot, day) {
      await imageUsageCollection().updateOne(
        { _id: `${bot.sessionId}:${day}`, count: { $gt: 0 } },
        { $inc: { count: -1 } },
      )
    },
  }
}
