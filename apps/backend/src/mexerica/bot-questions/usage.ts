import { db } from '@/lib/db'
import { countedUpsert } from '@/mexerica/counted-upsert'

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

export async function takeQuestion(bot: Bot, limit: number, now: Date) {
  index ??= usage()
    .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
    .catch((error: unknown) => {
      index = undefined
      throw error
    })
  await index

  return countedUpsert(() =>
    usage().updateOne(
      { _id: usageId(bot, now), count: { $lt: limit } },
      {
        $inc: { count: 1 },
        $setOnInsert: {
          teamId: bot.teamId,
          userId: bot.userId,
          botId: bot.sessionId,
          expiresAt: new Date(now.getTime() + 2 * 86_400_000),
        },
      },
      { upsert: true },
    ),
  )
}

export const returnQuestion = (bot: Bot, now: Date) =>
  usage().updateOne({ _id: usageId(bot, now), count: { $gt: 0 } }, { $inc: { count: -1 } })

export const eraseQuestionUsage = (filter: { teamId: string } | { userId: string }) =>
  usage().deleteMany(filter)
