// What deleting an archived Bot would take, and the person's confirmed yes (MEP-1606).
import { ObjectId } from 'mongodb'

import { NOT_A_BOT } from '@/lib/agent/db/read-state'
import { isBotChat } from '@/lib/agent/db/archive'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { localSessionHasWork } from '@/lib/agent/run-admission'
import { getActiveAgentRunForSession } from '@/lib/agent/run-store'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { member } from '../bot-bridge/store'
import { storageFiles, storageSpaces } from '../bot-storage/store'
import { documents } from '../drive/storage'
import { eraseGuestFolders } from '../guest-folders/store'
import { keepForTasksOf } from '../held-access'
import { whatsappNumberCollection } from '../whatsapp/numbers'

import { botDocuments, documentFiles, sharedWithBot } from './documents'
import { keepBelow } from './heirs'
import { botDeletions, ensureBotDeletionIndexes } from './store'

import type { StorageFile } from '../bot-storage/types'
import type { BotDeletion, BotDeletionHome } from './store'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { ClientSession, Filter } from 'mongodb'

export type BotOwner = { teamId: string; userId: string }

/** Deleted Bots are listed this long after they are gone. */
const SHOWN_MS = 7 * 24 * 60 * 60_000

const notFound = () => new AppError(404, 'not_found', 'Bot not found')

/** Only an archived Bot of the person, in this team; nobody else's, a team admin's request included. */
const deletable = ({ teamId, userId }: BotOwner, sessionId: string): Filter<AgentConversation> => ({
  sessionId,
  teamId,
  userId,
  kind: { $exists: false },
  avatar: { $exists: true },
  visualOnlyAvatar: { $exists: false },
  archivedAt: { $exists: true },
})

/** The name the person types: compared as they see it, never as bytes. */
export const typedName = (name: string) => name.normalize('NFC').trim().replace(/\s+/gu, ' ')

/** What the person types to confirm; a Bot that was never named answers to "Bot". */
const nameOf = (bot: Pick<AgentConversation, 'title'>) => typedName(bot.title ?? '') || 'Bot'

/** The owner's 1:1 chats with the Bot and the Bot's topics: they are the Bot's conversation. */
async function partsOf(owner: BotOwner, botId: string, session?: ClientSession) {
  const scope = { teamId: owner.teamId, userId: owner.userId }
  const chats = await agentConversations()
    .find(
      { ...scope, kind: 'channel', external: { $exists: false }, agentSessionIds: botId },
      { session },
    )
    .toArray()
  const topics = await agentConversations()
    .find({ ...scope, botTopicOf: botId, avatar: { $exists: false } }, { session })
    .toArray()

  return { chats: chats.filter(isBotChat), topics }
}

async function working(userId: string, sessionIds: string[]) {
  for (const id of sessionIds)
    if (localSessionHasWork(userId, id) || (await getActiveAgentRunForSession(userId, id)))
      return true

  return false
}

async function filesOf(filter: Filter<StorageFile>) {
  const [found] = await storageFiles()
    .aggregate<{ count: number; bytes: number; onComputer: number }>([
      { $match: filter },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          bytes: { $sum: { $cond: [{ $eq: ['$state', 'ready'] }, '$size', 0] } },
          onComputer: { $sum: { $cond: [{ $eq: ['$location.provider', 'device'] }, 1, 0] } },
        },
      },
    ])
    .toArray()

  return {
    count: found?.count ?? 0,
    bytes: found?.bytes ?? 0,
    onComputer: found?.onComputer ?? 0,
  }
}

async function privateFilesOf({ teamId }: BotOwner, botId: string) {
  const spaces = await storageSpaces()
    .find({ teamId, kind: 'bot', ref: botId }, { projection: { _id: 1 } })
    .toArray()

  return filesOf({ spaceId: { $in: spaces.map((space) => space._id) } })
}

/** The documents, not their revisions; the bytes are of everything kept for them. */
async function documentsOf(ids: { teamId: string; sessionIds: string[] }) {
  const found = await documents()
    .find(botDocuments(ids), { projection: { _id: 1 } })
    .toArray()
  const kept = await filesOf(
    documentFiles(
      ids.teamId,
      found.map((row) => row._id),
    ),
  )

  return { ...kept, count: found.length }
}

export async function previewBotDeletion(owner: BotOwner, botId: string) {
  const bot = await agentConversations().findOne(deletable(owner, botId))

  if (!bot) throw notFound()
  const { chats, topics } = await partsOf(owner, botId)
  const sessionIds = [bot, ...chats, ...topics].map((row) => row.sessionId)
  const ids = { teamId: owner.teamId, sessionIds }
  const [files, own, shared, messages, triggers, tasks, groups, whatsapp, busy] = await Promise.all(
    [
      privateFilesOf(owner, botId),
      documentsOf(ids),
      documents().countDocuments(sharedWithBot(ids)),
      agentMessages().countDocuments({ sessionId: { $in: sessionIds } }),
      agentTriggers().countDocuments({ targetSessionId: { $in: sessionIds } }),
      agentConversations().countDocuments({
        ...NOT_A_BOT,
        teamId: owner.teamId,
        userId: owner.userId,
        parentSessionId: { $in: sessionIds },
        sessionId: { $nin: sessionIds },
      }),
      agentConversations().countDocuments({
        teamId: owner.teamId,
        kind: 'channel',
        agentSessionIds: botId,
        sessionId: { $nin: sessionIds },
      }),
      whatsappNumberCollection().countDocuments({ _id: botId }, { limit: 1 }),
      working(owner.userId, sessionIds),
    ],
  )

  return {
    name: nameOf(bot),
    busy,
    deletes: {
      files,
      documents: own,
      messages,
      topics: topics.length,
      triggers,
      whatsapp: whatsapp > 0,
    },
    keeps: { tasks, groups, documents: shared },
  }
}

const homesOf = (rows: AgentConversation[]): BotDeletionHome[] =>
  rows.flatMap((row) => [
    ...(row.archiveHomePendingEpochs ?? []).map((home) => ({ ...home, sessionId: row.sessionId })),
    ...(row.archivedAt || !row.runtimeId
      ? []
      : [
          {
            sessionId: row.sessionId,
            epoch: row.sessionHomeEpoch ?? 0,
            runtimeId: row.runtimeId,
            provider: row.agentRuntime ?? ('claude-code' as const),
          },
        ]),
  ])

/**
 * The person's yes. Who they are, their place in the team, the Bot being theirs, archived and
 * still called what they typed are all read again in the transaction that takes the Bot away; from
 * then on there is nothing left to unarchive. Sending it again answers with the same deletion.
 */
export async function confirmBotDeletion(
  owner: BotOwner,
  botId: string,
  typed: string,
  at = new Date(),
): Promise<BotDeletion> {
  await ensureBotDeletionIndexes()
  const earlier = await botDeletions().findOne({ _id: botId, ...owner })

  if (earlier) return earlier
  const seen = await agentConversations().findOne(deletable(owner, botId))

  if (!seen) throw notFound()
  if (typedName(typed) !== nameOf(seen))
    throw new AppError(400, 'bot_name_mismatch', 'The name does not match this Bot')
  const parts = await partsOf(owner, botId)

  if (
    await working(
      owner.userId,
      [seen, ...parts.chats, ...parts.topics].map((row) => row.sessionId),
    )
  )
    throw new AppError(409, 'bot_working', 'This Bot is still working. Try again when it stops.')
  const mine = { teamId: owner.teamId, userId: owner.userId }
  let deletion: BotDeletion | undefined

  for (const above of [seen, ...parts.topics]) await keepForTasksOf(above)
  try {
    await withTransaction(async (session) => {
      await member(owner, session)
      const bot = await agentConversations().findOneAndDelete(
        { ...deletable(owner, botId), title: seen.title },
        { session },
      )

      if (!bot) throw new AppError(409, 'bot_changed', 'This Bot changed. Open it again.')
      const { chats, topics } = await partsOf(owner, botId, session)
      const all = [bot, ...chats, ...topics]
      const sessionIds = all.map((row) => row.sessionId)

      await agentConversations().deleteMany(
        { _id: { $in: [...chats, ...topics].map((row) => row._id as ObjectId) } },
        { session },
      )
      await eraseGuestFolders(
        { teamId: owner.teamId, ownerId: owner.userId, sessionId: { $in: sessionIds } },
        session,
      )
      deletion = {
        _id: botId,
        teamId: owner.teamId,
        userId: owner.userId,
        name: nameOf(bot),
        sessionIds,
        state: 'running',
        freedBytes: 0,
        freedFiles: 0,
        homes: homesOf(all),
        createdAt: at,
        updatedAt: at,
      }
      for (const above of [bot, ...topics]) await keepBelow(above, mine, sessionIds, session)
      await botDeletions().insertOne(deletion, { session })
    })
  } catch (error) {
    // Two confirmations at once: the other one took the Bot, and this one answers with it.
    const other = await botDeletions().findOne({ _id: botId, ...owner })

    if (other) return other
    if (error instanceof AppError && error.code === 'bridge_unavailable') throw notFound()
    throw error
  }

  return deletion!
}

/** What an app sees. The space freed is told only once the deletion is over. */
export const publicBotDeletion = (deletion: BotDeletion) => ({
  id: deletion._id,
  name: deletion.name ?? '',
  state: deletion.state,
  createdAt: deletion.createdAt.toISOString(),
  ...(deletion.state === 'done'
    ? {
        finishedAt: deletion.finishedAt?.toISOString(),
        freed: { bytes: deletion.freedBytes, files: deletion.freedFiles },
      }
    : deletion.waiting
      ? { waiting: deletion.waiting }
      : {}),
})

export async function listBotDeletions(owner: BotOwner, at = new Date()) {
  const found = await botDeletions()
    .find({
      ...owner,
      $or: [{ state: 'running' }, { finishedAt: { $gt: new Date(at.getTime() - SHOWN_MS) } }],
    })
    .sort({ createdAt: -1 })
    .limit(50)
    .toArray()

  return found.map(publicBotDeletion)
}
