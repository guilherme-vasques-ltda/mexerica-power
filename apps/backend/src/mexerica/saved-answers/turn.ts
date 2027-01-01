// Which kept answers the running turn may read. Only a person's own private turn uses any: not a
// schedule, a delegation, a channel, a guest, an outside or a shared conversation.
import { config } from '@/config'
import { getConversationBySessionId } from '@/lib/agent/db'
import { memoryAudience } from '@/lib/claude-code-preview/preview-tools/memory-audience'
import { ownerDmTurn } from '@/mexerica/memory-control/owner-dm-turn'
import { memoryAllowed, preferences } from '@/mexerica/memory-control/settings'
import { markOthersAnswer } from '@/mexerica/others-answer-mark'
import { inReservedBoundary } from '@/mexerica/reserved-bots/tools'

import { accessTo } from './access'
import { agentOf, withRoot } from './agent'
import { fromOthers, savedAnswers, sensitiveAnswer, targetOf } from './store'

import type { Place, SavedAnswer } from './store'
import type { AgentConversation } from '@/lib/agent/db'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { Filter } from 'mongodb'

const SCOPES = ['agent', 'project', 'team'] as const

async function attended(ctx: PreviewToolContext) {
  if (
    !ctx.turnKey ||
    ctx.slackThread ||
    ctx.skybergaChat ||
    ctx.packageRoutine ||
    ctx.botTopicAnswerOnly ||
    ctx.lookupLimit ||
    (ctx.conversationOwnerUserId ?? ctx.userId) !== ctx.userId ||
    (ctx.callerTurnKey && ctx.callerTurnKey !== ctx.turnKey) ||
    (ctx.callerTurnOrigin && ctx.callerTurnOrigin !== ctx.turnOrigin)
  )
    return false

  return (ctx.turnOrigin === 'user' && ctx.turnHuman === true) || ownerDmTurn(ctx)
}

async function allowed(ctx: PreviewToolContext, family: readonly AgentConversation[]) {
  const checks = await Promise.all(
    family.map(
      async (one) =>
        !one.mexericaChromeReadAt && (await memoryAllowed(ctx.userId, ctx.teamId, one.sessionId)),
    ),
  )

  return checks.every(Boolean)
}

/** The places this turn reads, or nothing when it may use no kept answer. */
async function places(ctx: PreviewToolContext): Promise<Place[]> {
  const { userId, teamId, sessionId } = ctx

  if (!config.mexericaSavedAnswers || !(await attended(ctx))) return []
  if (await inReservedBoundary(sessionId)) return []
  const conversation = await getConversationBySessionId(sessionId)

  if (!conversation || conversation.kind === 'channel' || conversation.projectVisit) return []
  const family = await withRoot(conversation)
  const ownTopic = conversation.botTopicOf !== undefined

  if (!(await allowed(ctx, family)) || (await memoryAudience(ctx, { ownTopic })) !== 'private')
    return []
  const agent = await agentOf(conversation, true)

  if (agent && (await inReservedBoundary(agent.sessionId))) return []
  const candidates: Place[] = [
    ...(agent?._id ? [{ scope: 'agent' as const, conversationObjectId: agent._id }] : []),
    ...(conversation.mexericaProjectId
      ? [{ scope: 'project' as const, projectId: conversation.mexericaProjectId }]
      : []),
    { scope: 'team' },
  ]
  const seen = await Promise.all(
    candidates.map(async (place) => (await accessTo({ userId, teamId }, place)).see),
  )

  return candidates.filter((_, index) => seen[index])
}

async function ignored(userIds: string[], teamId: string) {
  const all = await Promise.all(userIds.map((userId) => preferences({ userId, teamId })))

  return new Set(all.flatMap((p) => [...p.ignoredSources, ...p.temporaryTasks]))
}

/** Newest first within each scope, this Agent's before the project's and the team's. */
export async function usableAnswers(
  ctx: PreviewToolContext,
  filter: Filter<SavedAnswer> = {},
): Promise<SavedAnswer[]> {
  const { teamId, userId } = ctx
  const targets = (await places(ctx)).map((place) => targetOf(teamId, place))

  if (!targets.length) return []
  const rows = await savedAnswers()
    .find({ ...filter, teamId, kind: 'answer', target: { $in: targets } })
    .sort({ updatedAt: -1 })
    .limit(200)
    .toArray()
  const excluded = await ignored([...new Set([userId, ...rows.map((row) => row.authorId)])], teamId)
  // Read again: a pause, a removal or a new turn may have come while the rows were read.
  const still = new Set((await places(ctx)).map((place) => targetOf(teamId, place)))

  return rows
    .filter(
      (row) =>
        still.has(row.target) &&
        !excluded.has(row.source.sessionId) &&
        !excluded.has(row.source.rootSessionId ?? row.source.sessionId) &&
        !sensitiveAnswer(row),
    )
    .sort((a, b) => SCOPES.indexOf(a.scope) - SCOPES.indexOf(b.scope))
}

/** Before any row reaches the Agent. It throws when it cannot record, and nothing is handed over. */
export async function handOver(ctx: PreviewToolContext, rows: SavedAnswer[]): Promise<void> {
  if (rows.some((row) => fromOthers(row, ctx.userId))) await markOthersAnswer(ctx.sessionId)
}
