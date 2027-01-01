// BERGA's routing (MEP-422): which machine, model and effort a delegated step runs on,
// with a readable receipt, and the catalog of Bots BERGA can choose from.
import { randomUUID } from 'node:crypto'

import { isBerga } from './marker'
import { ownProjectOf } from './project-bots'
import { routingSources } from './routing-candidates'
import { readUsage, sharedWith } from './routing-choice'
import { decideRoute } from './routing-decide'
import { readPolicy, recordReceipt, releaseReceipt, reserveRun } from './routing-policy'
import { spendThisMonth } from './routing-spend'
import { refuse, routeLocale, routeText, usd } from './routing-text'

import type { RouteChoice } from './routing-choice'
import type { RouteCandidate } from './routing-decide'
import type { BergaScope, StoredBergaRoutePolicy } from './routing-policy'
import type { RouteLocale } from './routing-text'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { RuntimeInstance } from '@/lib/claude-code-preview/runtime-instances'

import { agentConversations } from '@/lib/agent/db/shared'
import { currentPick } from '@/lib/agent/thread-runtime'
import { logError } from '@/lib/observability'
import { isProjectBot } from '@/mexerica/projects/bot-marker'

export { catalogBerga } from './routing-catalog'
export type { BergaBot } from './routing-catalog'
export { readBergaRoutePolicy, updateBergaRoutePolicy } from './routing-view'
export type { BergaRouteView } from './routing-view'
export { setupBergaRoutingIndexes } from './routing-policy'

export type BergaRouteStep = {
  title: string
  prompt: string
  runtimeId?: string
  model?: string
  effort?: string
  /** The Task the run belongs to. */
  sessionId?: string
}

export type BergaRoute = {
  runtimeId?: string
  model?: string
  effort?: string
  reason: string
  choice: RouteChoice
  receiptId: string
  policyRevision: number
}

export type RouteOptions = {
  key?: string
  locale?: string
  now?: Date
  /** The person chose to start this step although a ceiling held it. */
  overCeiling?: boolean
}

const BOT_FIELDS = {
  _id: 0,
  sessionId: 1,
  userId: 1,
  teamId: 1,
  title: 1,
  avatar: 1,
  kind: 1,
  archivedAt: 1,
  metadata: 1,
  external: 1,
  runtimeId: 1,
  claudeCodePreview: 1,
  initialSessionConfig: 1,
  projectBotOf: 1,
} as const

/** The Bot as stored now: the caller's copy may be stale or not the person's at all. */
async function liveBot(scope: BergaScope, botId: string, locale: RouteLocale) {
  const t = routeText(locale)
  const bot = (await agentConversations().findOne(
    { sessionId: botId },
    { projection: BOT_FIELDS },
  )) as AgentConversation | null

  if (!bot) throw refuse('not_a_bot', t.not_a_bot())
  if (bot.userId !== scope.userId || bot.teamId !== scope.teamId)
    throw refuse('not_own_bot', t.not_own_bot())
  if (
    bot.kind === 'channel' ||
    bot.external ||
    bot.avatar == null ||
    isBerga(bot) ||
    (isProjectBot(bot) && !(await ownProjectOf(scope, bot)))
  )
    throw refuse('not_a_bot', t.not_a_bot())
  if (bot.archivedAt) throw refuse('bot_archived', t.bot_archived(bot.title))

  return bot
}

function quotaReader(instances: Map<string, RuntimeInstance>, now: Date) {
  return async (candidate: RouteCandidate, model?: string) => {
    const instance = instances.get(candidate.id)

    if (!instance) return {}
    const quota = await routingSources.fetchRuntimeQuota(instance).catch((): undefined => undefined)
    const accountKey = quota?.accountKey ?? instance.local?.accountKey

    return {
      ...readUsage(quota, model, now),
      ...(accountKey ? { accountKey } : {}),
      sharedWith: sharedWith(instances, candidate.id, accountKey),
    }
  }
}

async function checkSpend(
  scope: BergaScope,
  bot: Pick<AgentConversation, 'sessionId' | 'title'>,
  policy: StoredBergaRoutePolicy | null,
  locale: RouteLocale,
  now: Date,
  stoppedTask?: string,
) {
  const max = policy?.maxCostUsdPerMonth

  if (max === undefined) return
  const t = routeText(locale)
  const spend = await spendThisMonth(scope, bot.sessionId, now, stoppedTask).catch(
    (error: unknown) => {
      logError('mexerica.berga.spend_unread', error)
    },
  )

  if (!spend || spend.incomplete) throw refuse('spend_unread', t.spend_unread(bot.title))
  if (spend.unmeasuredTurns > 0)
    throw refuse('spend_unmeasured', t.spend_unmeasured(bot.title, spend.unmeasuredTurns))
  const used = spend.measuredCostUsd ?? 0

  if (used >= max) throw refuse('spend_ceiling', t.spend_ceiling(bot.title, usd(used), usd(max)))

  return t.spend(usd(used), usd(max))
}

/**
 * Picks where one step of BERGA's runs, for the dispatcher. Pass the result to
 * prepareThread with the Bot as its source; an absent model or effort inherits the
 * Bot's. Refuses with AppError `berga_route_refused` rather than falling back silently.
 */
export async function pickBergaRoute(
  scope: BergaScope,
  bot: AgentConversation,
  step: BergaRouteStep,
  opts: RouteOptions = {},
): Promise<BergaRoute> {
  const locale = routeLocale(opts.locale)
  const now = opts.now ?? new Date()
  const key = opts.key ?? randomUUID()
  const live = await liveBot(scope, bot.sessionId, locale)

  try {
    return await route(scope, live, step, { ...opts, key, locale, now })
  } catch (error) {
    await releaseReceipt(scope, live.sessionId, key)
    throw error
  }
}

async function route(
  scope: BergaScope,
  bot: AgentConversation,
  step: BergaRouteStep,
  { key, locale, now, overCeiling }: RouteOptions & { key: string; locale: RouteLocale; now: Date },
): Promise<BergaRoute> {
  const t = routeText(locale)
  const { decision, policy } = await routeDecision(scope, bot, step, locale, now)
  const spendPart = overCeiling ? t.overCeiling : await checkSpend(scope, bot, policy, locale, now)
  const max = policy?.maxRunsPerMonth
  const reserved = await reserveRun(scope, bot.sessionId, key, overCeiling ? undefined : max, now)

  if (!reserved.fits) throw refuse('run_ceiling', t.run_ceiling(bot.title, max ?? 0))
  const parts = [
    ...decision.parts,
    ...(max !== undefined ? [t.runs(reserved.used, max)] : []),
    ...(spendPart ? [spendPart] : []),
  ]
  const reason = `${parts.join('; ')}.`
  const receiptId = await recordReceipt(scope, bot.sessionId, key, {
    runtimeId: decision.runtime.id,
    runtimeLabel: decision.runtime.label,
    provider: decision.runtime.provider,
    model: decision.model,
    effort: decision.effort,
    ...(step.sessionId ? { sessionId: step.sessionId } : {}),
    accountPlan: await routingSources
      .accountPlan(decision.runtime.id)
      .catch((): undefined => undefined),
    reason,
    policyRevision: policy?.revision ?? 0,
  })

  return {
    runtimeId: decision.runtime.id,
    ...(decision.model ? { model: decision.model } : {}),
    ...(decision.effort ? { effort: decision.effort } : {}),
    reason,
    choice: decision.choice,
    receiptId,
    policyRevision: policy?.revision ?? 0,
  }
}

/**
 * Before the same run is asked again: it is not a new run, so it keeps its place in the count,
 * but the owner's spend ceiling, as it is now, must still have room and a valid measure.
 */
export async function checkBergaCeiling(
  scope: BergaScope,
  bot: Pick<AgentConversation, 'sessionId' | 'title'>,
  stoppedTask: string,
  opts: { locale?: string; now?: Date } = {},
) {
  const policy = await readPolicy(scope, bot.sessionId)
  const locale = routeLocale(opts.locale)

  await checkSpend(scope, bot, policy, locale, opts.now ?? new Date(), stoppedTask)
}

/** Gives back a step's reservation when it never started, so it does not count. */
export async function releaseBergaRoute(scope: BergaScope, botId: string, key: string) {
  await releaseReceipt(scope, botId, key)
}

async function routeDecision(
  scope: BergaScope,
  bot: AgentConversation,
  step: BergaRouteStep,
  locale: RouteLocale,
  now: Date,
) {
  const [policy, machines] = await Promise.all([
    readPolicy(scope, bot.sessionId),
    routingSources.ownMachines(scope, locale),
  ])
  const decision = await decideRoute({
    locale,
    bot: { name: bot.title, runtimeId: bot.runtimeId, model: currentPick(bot).model },
    policy,
    step,
    candidates: machines.candidates,
    quotaOf: quotaReader(machines.instances, now),
  })

  return { decision, policy }
}

/** A forecast never reserves a run, creates a receipt or overrides a ceiling. */
export async function forecastRoute(
  scope: BergaScope,
  bot: AgentConversation,
  step: BergaRouteStep,
  language: string,
) {
  const locale = routeLocale(language)
  const live = await liveBot(scope, bot.sessionId, locale)
  const { decision, policy } = await routeDecision(scope, live, step, locale, new Date())

  return {
    runtimeId: decision.runtime.id,
    model: decision.model,
    effort: decision.effort,
    reason: decision.runtime.label,
    policyRevision: policy?.revision ?? 0,
  }
}
