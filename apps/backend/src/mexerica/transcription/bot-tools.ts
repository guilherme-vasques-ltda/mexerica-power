// The owner's per-bot choice of the transcription and translation tools (MEP-191 T8), both off
// until they turn one on. Kept apart from the bot's conversation, so nothing of Nuphos changes, and
// read only while the bot is still the same owner's: a bot handed to someone else starts off.
import { agentConversations } from '@/lib/agent/db/shared'
import { db } from '@/lib/db'

export type BotTools = { transcription: boolean; translation: boolean }

export type BotToolsRecord = BotTools & {
  /** The bot's conversation id. */
  _id: string
  teamId: string
  ownerId: string
  updatedAt: Date
}

export const BOT_TOOLS_OFF: BotTools = { transcription: false, translation: false }

export const botToolsCollection = () =>
  db().collection<BotToolsRecord>('mexerica_transcription_bot_tools')

/** What the owner turned on for this bot; all off when they chose nothing or the bot changed hands. */
export async function readBotTools(botId: string, ownerId: string): Promise<BotTools> {
  const found = await botToolsCollection().findOne({ _id: botId, ownerId })

  return found
    ? { transcription: found.transcription, translation: found.translation }
    : BOT_TOOLS_OFF
}

export async function saveBotTools(
  bot: { botId: string; teamId: string; ownerId: string },
  tools: BotTools,
  now: Date,
): Promise<BotTools> {
  await botToolsCollection().updateOne(
    { _id: bot.botId },
    { $set: { teamId: bot.teamId, ownerId: bot.ownerId, ...tools, updatedAt: now } },
    { upsert: true },
  )

  return tools
}

/** Drops the choices of bots that were deleted; run by the erasure sweep. */
export async function dropGoneBotTools(): Promise<number> {
  let dropped = 0
  let page: string[]
  let after = ''

  do {
    page = (
      await botToolsCollection()
        .find({ _id: { $gt: after } }, { projection: { _id: 1 } })
        .sort({ _id: 1 })
        .limit(200)
        .toArray()
    ).map((row) => row._id)
    if (!page.length) break
    after = page[page.length - 1]!
    const live = new Set(
      (
        await agentConversations()
          .find({ sessionId: { $in: page } }, { projection: { sessionId: 1 } })
          .toArray()
      ).map((row) => row.sessionId),
    )
    const gone = page.filter((id) => !live.has(id))

    if (gone.length)
      dropped += (await botToolsCollection().deleteMany({ _id: { $in: gone } })).deletedCount
  } while (page.length === 200)

  return dropped
}
