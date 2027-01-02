import { db } from '@/lib/db'
import { countedUpsert } from '@/mexerica/counted-upsert'

import type { ClientSession } from 'mongodb'

type QuestionUsage = {
  _id: string
  teamId: string
  userId: string
  botId: string
  count: number
  expiresAt: Date
}

export const QUESTION_USAGE_COLLECTION = 'mexerica_bot_question_usage'
const usage = () => db().collection<QuestionUsage>(QUESTION_USAGE_COLLECTION)

type Bot = { sessionId: string; teamId: string; userId: string }

export const questionDay = (now: Date) => now.toISOString().slice(0, 10)
const usageId = (bot: Bot, now: Date) => `${bot.sessionId}:${questionDay(now)}`
let index: Promise<string> | undefined

export async function atQuestionLimit(bot: Bot, limit: number, now: Date) {
  return Boolean(
    await usage().findOne(
      { _id: usageId(bot, now), count: { $gte: limit } },
      { projection: { _id: 1 } },
    ),
  )
}

export function ensureQuestionUsageIndex() {
  index ??= usage()
    .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
    .catch((error: unknown) => {
      index = undefined
      throw error
    })

  return index
}

export async function takeQuestion(bot: Bot, limit: number, now: Date, session?: ClientSession) {
  const _id = usageId(bot, now)
  const increment = (filter: { _id: string; count?: { $lt: number } }) =>
    usage().updateOne(
      filter,
      {
        $inc: { count: 1 },
        $setOnInsert: {
          teamId: bot.teamId,
          userId: bot.userId,
          botId: bot.sessionId,
          expiresAt: new Date(now.getTime() + 2 * 86_400_000),
        },
      },
      { upsert: true, session },
    )

  if (session) {
    // A duplicate-key error aborts a MongoDB transaction, so check the limit first.
    const current = await usage().findOne({ _id }, { session, projection: { count: 1 } })

    if (current && current.count >= limit) return false
    await increment({ _id })

    return true
  }

  await ensureQuestionUsageIndex()

  return countedUpsert(() => increment({ _id, count: { $lt: limit } }))
}

export const returnQuestion = (bot: Bot, now: Date, session?: ClientSession) =>
  usage().updateOne(
    { _id: usageId(bot, now), count: { $gt: 0 } },
    { $inc: { count: -1 } },
    { session },
  )

export const eraseQuestionUsage = (filter: { teamId: string } | { userId: string }) =>
  usage().deleteMany(filter)
