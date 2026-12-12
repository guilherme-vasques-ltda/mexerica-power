// What the person reads and edits of one of their Bots' routing rule, for the routes
// the BERGA module mounts. Only the Bot's owner reaches it.
import { agentConversations } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'

import { isBerga } from './marker'
import { routingSources } from './routing-candidates'
import {
  bergaRoutePolicyWrite,
  monthOf,
  readPolicy,
  recentReceipts,
  runsThisMonth,
  savePolicy,
} from './routing-policy'
import { spendThisMonth } from './routing-spend'
import { routeLocale, ruleText } from './routing-text'

import type { BergaRoutePolicy, BergaScope, StoredBergaRoutePolicy } from './routing-policy'

export type BergaRouteView = {
  botId: string
  revision: number
  policy: (BergaRoutePolicy & { updatedAt: string }) | null
  rule: string
  runtimes: {
    runtimeId: string
    label: string
    provider: string
    kind: 'external' | 'development' | 'local'
    ready: boolean
    unavailable?: string
    current: boolean
    allowed: boolean
  }[]
  usage: { month: string; runs: number; measuredCostUsd?: number; unmeasuredTurns: number }
  receipts: { at: string; runtime?: string; model?: string; effort?: string; reason: string }[]
}

const POLICY_FIELDS = [
  'runtimeIds',
  'models',
  'model',
  'effort',
  'maxRunsPerMonth',
  'maxCostUsdPerMonth',
  'summary',
  'capabilities',
] as const

async function ownBot(scope: BergaScope, botId: string) {
  const bot = await agentConversations().findOne(
    { sessionId: botId, userId: scope.userId, teamId: scope.teamId },
    {
      projection: {
        _id: 0,
        sessionId: 1,
        avatar: 1,
        kind: 1,
        external: 1,
        metadata: 1,
        runtimeId: 1,
      },
    },
  )

  if (!bot || bot.kind === 'channel' || bot.external || bot.avatar == null || isBerga(bot))
    throw new AppError(404, 'bot_not_found', 'Bot not found.')

  return bot
}

function policyOut(stored: StoredBergaRoutePolicy | null) {
  if (!stored) return null
  const fields = Object.fromEntries(
    POLICY_FIELDS.filter((field) => stored[field] !== undefined).map((field) => [
      field,
      stored[field],
    ]),
  )

  return { ...fields, updatedAt: stored.updatedAt.toISOString() } as BergaRoutePolicy & {
    updatedAt: string
  }
}

export async function readBergaRoutePolicy(
  scope: BergaScope,
  botId: string,
  opts: { locale?: string; now?: Date } = {},
): Promise<BergaRouteView> {
  const locale = routeLocale(opts.locale)
  const now = opts.now ?? new Date()
  const bot = await ownBot(scope, botId)
  const [stored, machines, runs, spend, receipts] = await Promise.all([
    readPolicy(scope, botId),
    routingSources.ownMachines(scope, locale),
    runsThisMonth(scope, botId, now),
    spendThisMonth(scope, botId, now),
    recentReceipts(scope, botId),
  ])
  const allowed = new Set(stored?.runtimeIds?.length ? stored.runtimeIds : [bot.runtimeId])
  const labelOf = (id: string) => machines.candidates.get(id)?.label ?? id

  return {
    botId,
    revision: stored?.revision ?? 0,
    policy: policyOut(stored),
    rule: ruleText(stored, labelOf, locale),
    runtimes: [...machines.candidates.values()].map((c) => ({
      runtimeId: c.id,
      label: c.label,
      provider: c.provider,
      kind: c.kind,
      ready: !c.blocked,
      ...(c.blocked ? { unavailable: c.blocked } : {}),
      current: c.id === bot.runtimeId,
      allowed: allowed.has(c.id),
    })),
    usage: { month: monthOf(now), runs, ...spend },
    receipts: receipts.map((r) => ({
      at: r.updatedAt.toISOString(),
      ...(r.runtimeLabel ? { runtime: r.runtimeLabel } : {}),
      ...(r.model ? { model: r.model } : {}),
      ...(r.effort ? { effort: r.effort } : {}),
      reason: r.reason,
    })),
  }
}

/**
 * Saves the owner's rule over the revision they read. A machine must be one of the
 * owner's own; an offline one may still be listed, since it can come back.
 */
export async function updateBergaRoutePolicy(
  scope: BergaScope,
  botId: string,
  body: unknown,
  opts: { locale?: string; now?: Date } = {},
): Promise<BergaRouteView> {
  const parsed = bergaRoutePolicyWrite.safeParse(body)

  if (!parsed.success)
    throw new AppError(400, 'berga_route_invalid', 'Invalid routing rule.', {
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    })
  await ownBot(scope, botId)
  const { revision, policy } = parsed.data

  if (policy?.runtimeIds?.length) {
    const { candidates } = await routingSources.ownMachines(scope, routeLocale(opts.locale))
    const foreign = policy.runtimeIds.filter((id) => !candidates.has(id))

    if (foreign.length)
      throw new AppError(400, 'berga_route_invalid', 'Only your own machines in this team.', {
        runtimeIds: foreign,
      })
  }
  const saved = await savePolicy(scope, botId, revision, policy && dedupe(policy))

  if (!saved)
    throw new AppError(409, 'berga_route_conflict', 'The rule changed meanwhile. Reload it.')

  return readBergaRoutePolicy(scope, botId, opts)
}

const unique = (list?: string[]) => (list ? [...new Set(list)] : undefined)

function dedupe(policy: BergaRoutePolicy): BergaRoutePolicy {
  const runtimeIds = unique(policy.runtimeIds)
  const models = unique(policy.models)
  const capabilities = unique(policy.capabilities)

  return {
    ...policy,
    ...(runtimeIds ? { runtimeIds } : {}),
    ...(models ? { models } : {}),
    ...(capabilities ? { capabilities } : {}),
  }
}
