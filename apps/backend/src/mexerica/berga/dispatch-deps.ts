import { isProjectBot } from '../projects/bot-marker'

import { clip, LIMITS } from './dispatch-store'
import { BERGA_SOURCE } from './marker'
import { mayGiveProjectWork } from './project-bots'

import type { BergaRequestDoc, BergaRoute, BergaScope, StoredStep } from './dispatch-store'
import type { ReviewerPick } from './reviewer-pick'
import type { executeConversationTurn } from '@/lib/agent/conversation-turn'
import type { AgentConversation } from '@/lib/agent/db'
import type { ThreadActor, ThreadTurn } from '@/lib/agent/thread-bridge'
import type { prepareThread } from '@/lib/agent/thread-delegation'

import { getConversationBySessionId } from '@/lib/agent/db'
import { isBot } from '@/lib/agent/db/access'
import { taskReports } from '@/lib/agent/task-reports'
import { AppError } from '@/lib/errors'
import { sameBoundary } from '@/mexerica/reserved-bots/boundary'

type RouteAsk = Pick<
  StoredStep,
  'title' | 'prompt' | 'runtimeId' | 'model' | 'effort' | 'sessionId'
>

/** The native calls a request makes, as one seam the tests replace. Lazy: the turn graph imports this module. */
export const bergaDispatchDeps = {
  checkMethod: async (
    ...args: Parameters<typeof import('../bot-packages/required-method').checkRequiredMethod>
  ) => (await import('../bot-packages/required-method')).checkRequiredMethod(...args),
  prepareThread: async (...args: Parameters<typeof prepareThread>) =>
    (await import('@/lib/agent/thread-delegation')).prepareThread(...args),
  startTurn: async (data: ThreadTurn) => {
    const { startThreadTurn } = await import('@/lib/agent/thread-bridge')

    await startThreadTurn(data)
  },
  stopThread: async (actor: ThreadActor, threadId: string) => {
    const { stopAgentThread } = await import('@/lib/agent/thread-stop')

    await stopAgentThread(actor, threadId)
  },
  executeTurn: async (...args: Parameters<typeof executeConversationTurn>) =>
    (await import('@/lib/agent/conversation-turn')).executeConversationTurn(...args),
  forecastRoute: async (
    scope: BergaScope,
    bot: AgentConversation,
    step: RouteAsk,
    locale: string,
  ): Promise<BergaRoute> => (await import('./routing')).forecastRoute(scope, bot, step, locale),
  pickRoute: async (
    scope: BergaScope,
    bot: AgentConversation,
    step: RouteAsk,
    opts: { key: string; locale: string; overCeiling?: boolean },
  ): Promise<BergaRoute> => (await import('./routing')).pickBergaRoute(scope, bot, step, opts),
  checkReviewerRuntime: async (scope: BergaScope, pick: ReviewerPick) =>
    (await import('./reviewer-runtime')).assertReviewerRuntime(scope, pick),
  checkCeiling: async (
    scope: BergaScope,
    bot: AgentConversation,
    stoppedTask: string,
    opts: { locale: string },
  ) => (await import('./routing')).checkBergaCeiling(scope, bot, stoppedTask, opts),
  releaseRoute: async (scope: BergaScope, botId: string, key: string) =>
    (await import('./routing')).releaseBergaRoute(scope, botId, key),
}

export const refuseStep = (message: string) => new AppError(409, 'berga_step_refused', message)
export const reasonOf = (error: unknown) =>
  clip(error instanceof Error ? error.message : String(error), LIMITS.reason)
/** The Mongo path of one field of one step. */
export const stepField = (index: number, field: string) => `steps.${String(index)}.${field}`

export const isBergaOrigin = (c: AgentConversation) =>
  c.kind !== 'channel' &&
  !c.external &&
  !c.parentSessionId &&
  !c.archivedAt &&
  (c.metadata?.source === BERGA_SOURCE || isBot(c))

/** One of the person's own Bots that may take a step now: checked at dispatch and again at each start. */
export async function eligibleBot(scope: BergaScope, botId: string, originSessionId: string) {
  const bot = await getConversationBySessionId(botId)

  if (
    bot?.userId !== scope.userId ||
    bot.teamId !== scope.teamId ||
    !isBot(bot) ||
    bot.external ||
    bot.metadata?.source === BERGA_SOURCE
  )
    throw refuseStep(`Bot ${botId}: only your own Bots in this team can take a Berga step.`)
  if (bot.sessionId === originSessionId)
    throw refuseStep(`Bot ${botId}: delegate to another Bot, not to the chat that asks.`)
  if (isProjectBot(bot)) {
    if (!(await mayGiveProjectWork(scope, bot, originSessionId)))
      throw refuseStep(
        `Bot ${botId}: a project’s Bot takes work only from Berga’s private chat with the person who made the project, while the project is private.`,
      )
  } else if (!(await sameBoundary(originSessionId, bot.sessionId)))
    throw refuseStep(`Bot ${botId} is reserved by its owner: no other Bot gives it work.`)
  if (bot.archivedAt) throw refuseStep(`Bot ${botId} is archived.`)
  if (bot.botOnboarding === 'pending' || bot.botOnboarding === 'active')
    throw refuseStep(`Bot ${botId} is still being set up by its owner.`)

  return bot
}

export const scopeOf = (doc: Pick<BergaRequestDoc, 'teamId' | 'userId'>): BergaScope => ({
  teamId: doc.teamId,
  userId: doc.userId,
})
/** A step's Task is started and stopped as its Bot, never as the chat that asked. */
export const botActor = (doc: BergaRequestDoc, botId: string): ThreadActor => ({
  userId: doc.userId,
  teamId: doc.teamId,
  sessionId: botId,
  locale: doc.locale,
})

/** On what a request sends: where it was asked, and whether a report in it is not only the owner's (own-request/mark.ts). */
export async function requestMarks(doc: BergaRequestDoc) {
  const sessionId = { $in: doc.steps.map((step) => step.sessionId) }
  const marked = (mark: 'askedByOthers' | 'agentWritten') =>
    taskReports().findOne({ sessionId, [mark]: true }, { projection: { _id: 1 } })
  const [others, written] = await Promise.all([marked('askedByOthers'), marked('agentWritten')])

  return {
    askedFrom: { sessionId: doc.originSessionId, at: doc.createdAt.toISOString() },
    ...(others ? { askedByOthers: true as const } : {}),
    ...(written ? { agentWritten: true as const } : {}),
  }
}

export async function stopTask(doc: BergaRequestDoc, step: StoredStep) {
  try {
    await bergaDispatchDeps.stopThread(botActor(doc, step.botId), step.sessionId)

    return
  } catch (error) {
    return `Stop requested, but not confirmed: ${reasonOf(error)}`
  }
}
