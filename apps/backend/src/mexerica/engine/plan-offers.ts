import { createHash, randomUUID } from 'node:crypto'

import { config } from '@/config'
import { getConversationBySessionId } from '@/lib/agent/db'
import { isLiveBotOf } from '@/lib/agent/db/read-state'
import { day } from '@/mexerica/plugins/contract'
import { pluginReads } from '@/mexerica/plugins/store'

import { ENGINE } from './report'

import type { Scope } from '@/mexerica/plugins/contract'
import type { ChatGrant } from './actions'

type Target = { id: string; project: string }
const key = (scope: Scope, ...parts: string[]) => ({
  userId: scope.userId,
  teamId: scope.teamId,
  _id: createHash('sha256')
    .update(JSON.stringify([scope.userId, scope.teamId, ...parts]))
    .digest('hex'),
})
const forTurn = (scope: Scope, sessionId: string, grant: ChatGrant) =>
  key(scope, 'engine-plan-turn-v1', sessionId, grant.runtime, grant.turn)
const forBot = (scope: Scope, botId: string) => key(scope, 'engine-plan-support-v1', botId)

export async function issuePlanOffer(
  scope: Scope,
  sessionId: string,
  botId: string,
  grant: ChatGrant,
  targets: Target[],
) {
  const now = Date.now()
  const offer = await pluginReads().findOneAndUpdate(
    forTurn(scope, sessionId, grant),
    {
      $setOnInsert: {
        planOffer: { proposalId: randomUUID(), targets },
        expiresAt: new Date(now + day),
      },
      $inc: { negotiations: 1 },
    },
    { upsert: true, returnDocument: 'after' },
  )

  if (!offer?.planOffer || offer.expiresAt.getTime() <= now) return
  await pluginReads().updateOne(
    forBot(scope, botId),
    { $set: { planRuntime: grant.runtime, expiresAt: new Date(now + 10 * 60_000) } },
    { upsert: true },
  )

  return {
    planTurn: 1,
    sessionId,
    turnKey: grant.turn,
    proposalId: offer.planOffer.proposalId,
    targets: offer.planOffer.targets.filter((target) =>
      targets.some((current) => current.id === target.id && current.project === target.project),
    ),
  }
}

export const readPlanOffer = (scope: Scope, sessionId: string, grant: ChatGrant) =>
  pluginReads().findOne({ ...forTurn(scope, sessionId, grant), expiresAt: { $gt: new Date() } })

export async function supportsPlanOffer(scope: Scope, botId: string) {
  if (!config.mexericaEngineEnabled) return false
  try {
    const [bot, row] = await Promise.all([
      getConversationBySessionId(botId),
      pluginReads().findOne({ ...forBot(scope, botId), expiresAt: { $gt: new Date() } }),
    ])

    return Boolean(
      isLiveBotOf(bot, scope.userId, scope.teamId) &&
      bot.agentRuntime === ENGINE &&
      row?.planRuntime &&
      row.planRuntime === bot.runtimeId,
    )
  } catch {
    return false
  }
}
