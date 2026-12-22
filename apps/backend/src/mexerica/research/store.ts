// Where research keeps its state, in collections of Mexerica's own: each person's sealed keys, the
// one service in use and the Bots let into each, and what each Bot used per turn and per day.
import { randomUUID } from 'node:crypto'

import { MongoServerError, ObjectId } from 'mongodb'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { accountDeletionRequested, mongoVoiceKeyStore } from '@/mexerica/voice/key-store'

import { researchService } from './services'

import type { ResearchService } from './services'
import type { voiceKeyCollection } from '@/mexerica/voice/key-store'
import type { StorageBot } from '@/mexerica/bot-storage/bots'

export type ResearchChoice = {
  /** The one service in use; a single field, so there are never two. */
  active: ResearchService | null
  /** Made anew each time `active` changes, so a change and a change back are both seen. */
  revision: string
  /** The Bots let into each service. */
  bots: Record<ResearchService, string[]>
}

type ChoiceDoc = {
  /** The person. */
  _id: string
  active?: ResearchService | null
  revision?: string
  bots?: Partial<Record<ResearchService, string[]>>
  updatedAt: Date
}

type TurnDoc = {
  /** `${sessionId}:${turnKey}`. */
  _id: string
  revision: string
  count: number
  payerUserId: string
  teamId: string
  expiresAt: Date
}

type UsageDoc = {
  /** `${botId}:${day}`. */
  _id: string
  botId: string
  teamId: string
  /** The Bot's maker, whose key paid. */
  payerUserId: string
  day: string
  count: number
  expiresAt: Date
}

export type ResearchChoiceStore = {
  read(userId: string): Promise<ResearchChoice>
  setActive(userId: string, service: ResearchService | null): Promise<void>
  /** Takes the service out of use, if it is the one in use. */
  clearActive(userId: string, service: ResearchService): Promise<void>
  allowBot(userId: string, service: ResearchService, botId: string, allowed: boolean): Promise<void>
}

export type ResearchTurn = { sessionId: string; turnKey: string }

export type ResearchUsageStore = {
  /** Takes one call of the turn, which keeps the choice its first call was made with. */
  admit(
    bot: StorageBot,
    turn: ResearchTurn,
    revision: string,
    limit: number,
  ): Promise<'ok' | 'changed' | 'limit'>
  /** Takes one call of the Bot's day, or false once the day's limit is spent. */
  reserve(bot: StorageBot, day: string, limit: number): Promise<boolean>
  /** Gives a call of the day back, when the service surely did nothing. */
  release(bot: StorageBot, day: string): Promise<void>
}

const DAY_MS = 24 * 60 * 60 * 1000
/** Longer than any turn runs. */
const TURN_KEPT_MS = 7 * DAY_MS
/** The use of a day is kept this long, for the person to see what their Bots spent. */
const USAGE_KEPT_MS = 90 * DAY_MS
/** Bots one person may let into a service. */
const RESEARCH_BOTS_MAX = 500

type KeyCollection = ReturnType<typeof voiceKeyCollection>

/** The sealed research keys, apart from the voice keys so a voice screen never lists one. */
export const researchKeyCollection = (): KeyCollection => db().collection('mexerica_research_keys')
export const researchChoiceCollection = () =>
  db().collection<ChoiceDoc>('mexerica_research_choices')
export const researchTurnCollection = () => db().collection<TurnDoc>('mexerica_research_turns')
export const researchUsageCollection = () => db().collection<UsageDoc>('mexerica_research_usage')

export const mongoResearchKeyStore = () => mongoVoiceKeyStore(researchKeyCollection)

export async function eraseAccountResearch(userId: string): Promise<void> {
  await researchKeyCollection().deleteMany({ userId: new ObjectId(userId) })
  await researchChoiceCollection().deleteOne({ _id: userId })
  await researchTurnCollection().deleteMany({ payerUserId: userId })
  await researchUsageCollection().deleteMany({ payerUserId: userId })
}

export const NO_RESEARCH: ResearchChoice = {
  active: null,
  revision: '',
  bots: { exa: [], firecrawl: [] },
}

const choiceOf = (doc: ChoiceDoc | null): ResearchChoice => ({
  active: doc?.active && researchService(doc.active) ? doc.active : null,
  revision: doc?.revision ?? '',
  bots: { exa: doc?.bots?.exa ?? [], firecrawl: doc?.bots?.firecrawl ?? [] },
})

/** A choice saved while its person's account deletion is asked for never outlives the request. */
export function mongoResearchChoiceStore(
  deletionRequested = accountDeletionRequested,
): ResearchChoiceStore {
  const settled = async (userId: string) => {
    if (!(await deletionRequested(userId))) return
    await eraseAccountResearch(userId)
    throw new AppError(409, 'account_deletion_pending', 'This account is being deleted')
  }

  return {
    async read(userId) {
      return choiceOf(await researchChoiceCollection().findOne({ _id: userId }))
    },
    async setActive(userId, service) {
      const { active } = choiceOf(await researchChoiceCollection().findOne({ _id: userId }))

      if (active === service) return
      await researchChoiceCollection().updateOne(
        { _id: userId },
        { $set: { active: service, revision: randomUUID(), updatedAt: new Date() } },
        { upsert: true },
      )
      await settled(userId)
    },
    async clearActive(userId, service) {
      await researchChoiceCollection().updateOne(
        { _id: userId, active: service },
        { $set: { active: null, revision: randomUUID(), updatedAt: new Date() } },
      )
    },
    async allowBot(userId, service, botId, allowed) {
      const field = `bots.${service}`

      if (!allowed) {
        await researchChoiceCollection().updateOne(
          { _id: userId },
          { $pull: { [field]: botId }, $set: { updatedAt: new Date() } },
        )

        return
      }
      const { bots } = choiceOf(await researchChoiceCollection().findOne({ _id: userId }))

      if (!bots[service].includes(botId) && bots[service].length >= RESEARCH_BOTS_MAX)
        throw new AppError(409, 'research_bots_limit', 'Too many Bots may use this service')
      await researchChoiceCollection().updateOne(
        { _id: userId },
        { $addToSet: { [field]: botId }, $set: { updatedAt: new Date() } },
        { upsert: true },
      )
      await settled(userId)
    },
  }
}

let indexed: Promise<unknown> | undefined

const ready = () => {
  indexed ??= Promise.all(
    [researchTurnCollection(), researchUsageCollection()].map((rows) =>
      rows.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    ),
  ).catch((error: unknown) => {
    indexed = undefined
    throw error
  })

  return indexed
}

/** Whether the write took a call; false when its row exists and no longer fits the filter. */
async function counted(write: () => Promise<unknown>, again = true): Promise<boolean> {
  await ready()
  try {
    await write()

    return true
  } catch (error) {
    // The row did not match, so the upsert tried to add another one and met the key.
    if (!(error instanceof MongoServerError) || error.code !== 11000) throw error

    // Two first calls at once: the other one added the row, so this one may still count in it.
    return again && counted(write, false)
  }
}

export function mongoResearchUsageStore(now: () => Date = () => new Date()): ResearchUsageStore {
  const kept = (ms: number) => new Date(now().getTime() + ms)
  const payer = (bot: StorageBot) => ({ teamId: bot.teamId, payerUserId: bot.userId })

  return {
    async admit(bot, turn, revision, limit) {
      const _id = `${turn.sessionId}:${turn.turnKey}`
      const taken = await counted(() =>
        researchTurnCollection().updateOne(
          { _id, revision, count: { $lt: limit } },
          { $inc: { count: 1 }, $setOnInsert: { ...payer(bot), expiresAt: kept(TURN_KEPT_MS) } },
          { upsert: true },
        ),
      )

      if (taken) return 'ok'
      const row = await researchTurnCollection().findOne({ _id })

      return row?.revision === revision ? 'limit' : 'changed'
    },
    reserve: (bot, day, limit) =>
      counted(() =>
        researchUsageCollection().updateOne(
          { _id: `${bot.sessionId}:${day}`, count: { $lt: limit } },
          {
            $inc: { count: 1 },
            $setOnInsert: {
              botId: bot.sessionId,
              ...payer(bot),
              day,
              expiresAt: kept(USAGE_KEPT_MS),
            },
          },
          { upsert: true },
        ),
      ),
    async release(bot, day) {
      await researchUsageCollection().updateOne(
        { _id: `${bot.sessionId}:${day}`, count: { $gt: 0 } },
        { $inc: { count: -1 } },
      )
    },
  }
}
