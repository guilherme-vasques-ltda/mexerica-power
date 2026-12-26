// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Which Bots use a new account of the connectors that keep their own list of Bots on the account
// (the official ones, Otto and Todoist). The choice is the one Mexerica Plugins accounts ask for;
// here it is written on the account's own list, which stays the only place that is read.
import { z } from 'zod'

import { agentConversations } from '@/lib/agent/db/shared'
import { logError } from '@/lib/observability'

import { takesAccountsOf } from './account-bot'
import { ownBots } from './connection-bot-access'
import { CONNECTION_EFFECTS } from './connection-policy'
import { followsAllBots } from './connection-policy-store'
import { officialMcpConnections } from './official-mcp/store'
import { ottoConnections } from './otto/store'
import { todoistConnections } from './todoist/store'

import type { ConfirmedBots } from './connection-bot-access'

/** Bots one account may list, as many as a person may confirm at once. */
export const MAX_ACCOUNT_BOTS = 1000

/** The filter that leaves room for one more Bot in the list `field`. */
export const roomForBot = (field: 'botIds' | 'bots') => ({
  [`${field}.${String(MAX_ACCOUNT_BOTS - 1)}`]: { $exists: false },
})

/** Opening an account to the Bots made later gives them every action, so it says so. */
export const newBotsChoice = z.discriminatedUnion('allowed', [
  z.strictObject({ allowed: z.literal(true), confirmAllActions: z.literal(true) }),
  z.strictObject({ allowed: z.literal(false) }),
])

/**
 * What a new account starts with. Without a confirmed choice, no Bot. A Bot confirmed by name has to
 * be live and the person's still; with all, a Bot they made while signing in gets in too.
 */
export async function accountBotsAtConnect(
  { teamId, userId }: { teamId: string; userId: string },
  confirmed: ConfirmedBots | undefined,
): Promise<{ botIds: string[]; newBots?: true }> {
  if (!confirmed) return { botIds: [] }
  const all = confirmed.mode === 'all'
  const named = new Set(confirmed.botIds)
  const off = new Set(confirmed.offIds)
  const botIds = (await ownBots(teamId, userId))
    .filter(
      (bot) =>
        takesAccountsOf(bot, userId, teamId) &&
        !(all && bot.migratedBot) &&
        (named.has(bot.sessionId) ||
          (all && !off.has(bot.sessionId) && followsAllBots(bot, userId, teamId))),
    )
    .map(({ sessionId }) => sessionId)
    .slice(0, MAX_ACCOUNT_BOTS)

  return { botIds, ...(all ? { newBots: true as const } : {}) }
}

/**
 * Lets a Bot its owner just made in the signed-in app into the accounts they opened to all their
 * Bots. One made any other way, a project's own Bot included, never comes here. One that was a Bot
 * before keeps the accounts it had: what its owner turned off stays off. A failure leaves it out,
 * never the Bot unmade.
 */
export async function openAccountsToNewBot(
  userId: string,
  teamId: string,
  botId: string,
): Promise<void> {
  const mine = { teamId, userId, newBots: true as const }
  const updatedAt = new Date()

  try {
    const skip = await agentConversations().findOne(
      { sessionId: botId, $or: [{ wasBot: true }, { migratedBot: true }] },
      { projection: { _id: 1 } },
    )

    if (skip) return
    await officialMcpConnections().updateMany(
      { ...mine, status: { $ne: 'closing' }, ...roomForBot('botIds') },
      { $addToSet: { botIds: botId }, $set: { updatedAt } },
    )
    await ottoConnections().updateMany(
      { ...mine, ...roomForBot('botIds') },
      { $addToSet: { botIds: botId }, $set: { updatedAt } },
    )
    await todoistConnections().updateMany(
      { ...mine, purpose: 'bots', 'bots.botId': { $ne: botId }, ...roomForBot('bots') },
      { $push: { bots: { botId, effects: [...CONNECTION_EFFECTS] } }, $set: { updatedAt } },
    )
  } catch (error) {
    logError('mexerica.account_bots.new_bot_failed', error, { user_id: userId, team_id: teamId })
  }
}
