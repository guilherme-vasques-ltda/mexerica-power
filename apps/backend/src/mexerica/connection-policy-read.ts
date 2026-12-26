// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { agentConversations } from '@/lib/agent/db'
import { db } from '@/lib/db'

import { ACCOUNT_BOT, takesAccountsOf } from './account-bot'
import { normalizeId } from './composio-departure-marks'

import type { ConnectionEffect, ConnectionPolicy, ConnectionPolicyMode } from './connection-policy'
import type { ClientSession, Collection, ObjectId } from 'mongodb'

/** One bot and one connection, both by stable id in one team. */
export type ConnectionPair = { teamId: string; botId: string; connection: string }

type StoredConnectionPolicy = ConnectionPair & {
  _id?: ObjectId
  mode: ConnectionPolicyMode
  effects: ConnectionEffect[]
  revision: number
  updatedBy: string
  updatedAt: Date
}

/**
 * The bot id an owner's choice for all their bots is saved under, those made later included. No
 * conversation has it, so a server that does not know it opens nothing.
 */
export const allBotsOf = (userId: string) => `*:${normalizeId(userId)}`
const isAllBots = (botId: string) => botId.startsWith('*:')

export const collection = (): Collection<StoredConnectionPolicy> =>
  db().collection<StoredConnectionPolicy>('mexerica_connection_policies')

export const connectionPolicyRevisions = (teamId: string, ids: string[]) =>
  collection()
    .find(
      { teamId, botId: { $in: [...ids, /^\*:/u] } },
      { projection: { botId: 1, connection: 1, revision: 1 } },
    )
    .sort({ botId: 1, connection: 1 })
    .toArray()

export const pairFilter = ({ teamId, botId, connection }: ConnectionPair) => ({
  teamId,
  botId,
  connection,
})

const FOLLOWS_ALL = { ...ACCOUNT_BOT, madeByOwner: 1, migratedBot: 1 } as const

/** Whether the owner's choice for all their bots reaches this one. */
export const followsAllBots = (
  bot: Parameters<typeof takesAccountsOf>[0] & { madeByOwner?: true; migratedBot?: true },
  ownerId: string,
  teamId: string,
) => takesAccountsOf(bot, ownerId, teamId) && bot.madeByOwner === true && !bot.migratedBot

/** The connections a bot uses only through its owner's choice for all their bots. */
export async function openThroughAll(teamId: string, botId: string, session?: ClientSession) {
  const bot = await agentConversations().findOne(
    { sessionId: botId, teamId },
    { projection: FOLLOWS_ALL, session },
  )

  if (!bot || !followsAllBots(bot, bot.userId, teamId)) return []
  const own = await collection().distinct('connection', { teamId, botId }, { session })
  const all = await collection()
    .find(
      { teamId, botId: allBotsOf(bot.userId), mode: 'all', connection: { $nin: own } },
      { projection: { connection: 1, mode: 1, effects: 1 }, session },
    )
    .toArray()

  return all.filter(({ connection }) => connection.startsWith('composio:'))
}

// These older paths otherwise run actions without a saved policy. Official MCP accounts
// have their own per-account Bot list, which remains authoritative after an individual grant.
const legacyDefault = /^(?:mcp|google-calendar|calendar-feed):/u

/** An explicit choice always wins. Only Plugins can inherit an open policy. */
export async function defaultPolicy(
  pair: ConnectionPair,
  session?: ClientSession,
): Promise<ConnectionPolicy | null> {
  const catalog = pair.connection.startsWith('composio:')

  if (isAllBots(pair.botId) || (!catalog && !legacyDefault.test(pair.connection))) return null
  const bot = await agentConversations().findOne(
    { sessionId: pair.botId, teamId: pair.teamId },
    { projection: FOLLOWS_ALL, session },
  )

  if (!catalog) return bot?.migratedBot ? { mode: 'none', effects: [], revision: 0 } : null
  if (!bot || !followsAllBots(bot, bot.userId, pair.teamId)) return null
  const all = await collection().countDocuments(
    { ...pairFilter({ ...pair, botId: allBotsOf(bot.userId) }), mode: 'all' },
    { session },
  )

  return all ? { mode: 'all', effects: [], revision: 0, inherited: true } : null
}
