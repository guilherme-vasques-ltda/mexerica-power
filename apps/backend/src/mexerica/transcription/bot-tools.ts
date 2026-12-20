// The owner's per-bot choice of the transcription and translation tools (MEP-191 T8), both off
// until they turn one on. Kept apart from the bot's conversation, so nothing of Nuphos changes, and
// read only while the bot is still the same owner's: a bot handed to someone else starts off.
import { randomUUID } from 'node:crypto'

import { MongoServerError } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { accountDeletionRequested } from '@/mexerica/voice/key-store'

import type { AreaView, SavedArea } from '@/mexerica/voice/bot-voice-areas'

export type BotTools = { transcription: boolean; translation: boolean }

export type BotToolsRecord = BotTools & {
  /** The bot's conversation id. */
  _id: string
  teamId: string
  ownerId: string
  updatedAt: Date
  revision?: string
  inherited?: boolean
}

export const BOT_TOOLS_OFF: BotTools = { transcription: false, translation: false }

export const botToolsCollection = () =>
  db().collection<BotToolsRecord>('mexerica_transcription_bot_tools')

type BotToolOwner = { botId: string; teamId: string; ownerId: string }

const values = (row: BotToolsRecord | null) =>
  row ? { transcription: row.transcription, translation: row.translation } : BOT_TOOLS_OFF

const toolsView = (row: BotToolsRecord | null): AreaView<'tools'> => ({
  value: values(row),
  revision: row?.revision ?? (row ? String(row.updatedAt.getTime()) : '0'),
  inherited: row?.inherited ?? !row,
})

const scope = ({ botId, teamId, ownerId }: BotToolOwner) => ({ _id: botId, teamId, ownerId })

const checkErasure = async (ownerId: string) => {
  if (!(await accountDeletionRequested(ownerId))) return
  await botToolsCollection().deleteMany({ ownerId })
  throw new AppError(409, 'account_deletion_pending', 'This account is being deleted')
}

/** What the owner turned on for this bot; all off when they chose nothing or the bot changed hands. */
export async function readBotTools(botId: string, ownerId: string): Promise<BotTools> {
  return values(await botToolsCollection().findOne({ _id: botId, ownerId }))
}

export async function saveBotTools(
  bot: BotToolOwner,
  tools: BotTools,
  now: Date,
): Promise<BotTools> {
  await botToolsCollection().updateOne(
    { _id: bot.botId },
    {
      $set: {
        teamId: bot.teamId,
        ownerId: bot.ownerId,
        ...tools,
        updatedAt: now,
        revision: randomUUID(),
        inherited: false,
      },
    },
    { upsert: true },
  )
  await checkErasure(bot.ownerId)

  return tools
}

export const botToolArea = async (bot: BotToolOwner) =>
  toolsView(await botToolsCollection().findOne(scope(bot)))

export async function saveBotToolArea(
  bot: BotToolOwner,
  tools: BotTools | null,
  ifRevision: string,
  now: Date,
): Promise<SavedArea<'tools'>> {
  const collection = botToolsCollection()
  const owned = scope(bot)
  const found = await collection.findOne({ _id: owned._id })
  const row = found?.ownerId === bot.ownerId && found.teamId === bot.teamId ? found : null
  const before = toolsView(row)
  const conflict = () =>
    new AppError(409, 'bot_voice_conflict', 'This Bot voice setting was changed; reload it first')

  if (before.revision !== ifRevision) throw conflict()
  const saved = await collection
    .findOneAndUpdate(
      found && !row
        ? { _id: found._id, ownerId: found.ownerId, teamId: found.teamId }
        : {
            ...owned,
            revision: row?.revision ?? { $exists: false },
            ...(row?.revision === undefined
              ? { updatedAt: row?.updatedAt ?? { $exists: false } }
              : {}),
          },
      {
        $set: {
          ...owned,
          ...(tools ?? BOT_TOOLS_OFF),
          updatedAt: now,
          revision: randomUUID(),
          inherited: tools === null,
        },
      },
      { upsert: found === null, returnDocument: 'after' },
    )
    .catch((error: unknown) => {
      if (error instanceof MongoServerError && error.code === 11000) return null
      throw error
    })

  if (!saved) throw conflict()
  await checkErasure(bot.ownerId)

  return { view: toolsView(saved), before: before.inherited ? null : before.value }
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
