// Which machine and model one delegated step runs on (MEP-422). Owner limits come
// first, then the step's explicit choice, then the Bot's rule, then the Bot itself.
import { assertModelAllowed } from './delegation-model'
import { choiceOf } from './routing-choice'
import { refuse, routeText } from './routing-text'

import type { AiName, PassedOver, RouteChoice } from './routing-choice'
import type { BergaRoutePolicy } from './routing-policy'
import type { RouteLocale } from './routing-text'

/** One of the person's own agents, with why it cannot run when it cannot. */
export type RouteCandidate = {
  id: string
  label: string
  provider: string
  kind: 'external' | 'development' | 'local'
  blocked?: string
  agent?: string
  account?: string
  computer?: string
}

export type CandidateQuota = {
  spent?: { resetsAt?: string }
  accountKey?: string
  /** Used share of its limit, in percent, only from a valid reading. */
  usedPercent?: number
  /** The person's other AIs on the same account. */
  sharedWith?: AiName[]
}

export type RouteDecisionInput = {
  locale: RouteLocale
  bot: { name: string; runtimeId?: string; model?: string }
  policy: BergaRoutePolicy | null
  step: { runtimeId?: string; model?: string; effort?: string }
  candidates: Map<string, RouteCandidate>
  quotaOf: (candidate: RouteCandidate, model?: string) => Promise<CandidateQuota>
}

export type RouteDecision = {
  runtime: RouteCandidate
  model?: string
  effort?: string
  /** The receipt's sentences, without the ceiling counts. */
  parts: string[]
  /** The same reason as data. */
  choice: RouteChoice
}

const isLocal = (c: RouteCandidate) => c.kind === 'local'

function allowedRuntimeIds(input: RouteDecisionInput): string[] {
  const listed = input.policy?.runtimeIds ?? []

  if (listed.length) return listed
  if (!input.bot.runtimeId)
    throw refuse('runtime_missing', routeText(input.locale).runtime_missing(input.bot.name))

  return [input.bot.runtimeId]
}

function labelOf(input: RouteDecisionInput, id: string) {
  return input.candidates.get(id)?.label ?? id
}

/** The model for a runtime: the step's, else the rule's, else the Bot's own when it stays put. */
function pickModel(input: RouteDecisionInput, runtime: RouteCandidate) {
  const t = routeText(input.locale)
  const { policy, step, bot } = input
  const allowed = policy?.models ?? []
  const stays = runtime.id === bot.runtimeId

  if (step.model) {
    assertModelAllowed(input.locale, bot.name, allowed, step.model)

    return { model: step.model, part: t.model(step.model, t.byStep) }
  }
  if (policy?.model) return { model: policy.model, part: t.model(policy.model, t.byRule) }

  return defaultModel(input, stays, allowed)
}

function defaultModel(input: RouteDecisionInput, stays: boolean, allowed: string[]) {
  const { bot, step, policy, locale } = input
  const t = routeText(locale)
  const model = stays ? bot.model : undefined

  if (model && (allowed.includes(model) || (!allowed.length && (step.effort || policy?.effort))))
    return { model, part: t.botModel(model) }
  const first = allowed[0]

  if (first) return { model: first, part: t.model(first, t.byRule) }

  return { part: stays ? t.botModel(bot.model) : t.agentModel }
}

function effortOf(input: RouteDecisionInput) {
  const effort = input.step.effort ?? input.policy?.effort

  return effort ? { effort, part: routeText(input.locale).effort(effort) } : { part: undefined }
}

/** Order of machines to try: the step's one alone, else the rule's list (first preferred). */
function runtimeOrder(input: RouteDecisionInput): { ids: string[]; why: string } {
  const t = routeText(input.locale)
  const allowed = allowedRuntimeIds(input)
  const requested = input.step.runtimeId

  if (requested) {
    if (!allowed.includes(requested))
      throw refuse(
        'runtime_not_allowed',
        t.runtime_not_allowed(input.bot.name, labelOf(input, requested)),
      )

    return { ids: [requested], why: t.byStep }
  }

  return { ids: allowed, why: input.policy?.runtimeIds?.length ? t.byRule : t.byOwn }
}

type Attempt =
  | { runtime: RouteCandidate; model?: string; modelPart: string; quota: CandidateQuota }
  | { failure: string; resetsAt?: string; usage: boolean }

async function attempt(
  input: RouteDecisionInput,
  id: string,
  spentAccounts: Set<string>,
): Promise<Attempt & { accountKey?: string }> {
  const t = routeText(input.locale)
  const runtime = input.candidates.get(id)

  if (!runtime) return { failure: t.notListed, usage: false }
  if (runtime.blocked) return { failure: runtime.blocked, usage: false }
  const { model, part } = pickModel(input, runtime)
  const quota = await input.quotaOf(runtime, model)

  if (quota.accountKey && spentAccounts.has(quota.accountKey))
    return { failure: t.usageLimit, usage: true, accountKey: quota.accountKey }
  if (quota.spent)
    return {
      failure: t.usageLimit,
      usage: true,
      resetsAt: quota.spent.resetsAt,
      accountKey: quota.accountKey,
    }

  return { runtime, ...(model ? { model } : {}), modelPart: part, quota }
}

/** A fallback keeps the first machine's agent and exposure (own computer vs. hosted). */
function sameKind(first: RouteCandidate | undefined, candidate: RouteCandidate | undefined) {
  return (
    first !== undefined &&
    candidate?.provider === first.provider &&
    isLocal(candidate) === isLocal(first)
  )
}

type Failure = Extract<Attempt, { failure: string }>

function chosen(
  input: RouteDecisionInput,
  result: Extract<Attempt, { runtime: RouteCandidate }>,
  where: string,
  passed?: PassedOver,
): RouteDecision {
  const t = routeText(input.locale)
  const effort = effortOf(input)
  const { usedPercent, sharedWith } = result.quota

  return {
    runtime: result.runtime,
    ...(result.model ? { model: result.model } : {}),
    ...(effort.effort ? { effort: effort.effort } : {}),
    parts: [
      `${t.runsOn(input.bot.name, result.runtime.label)} (${where})`,
      result.modelPart,
      ...(effort.part ? [effort.part] : []),
      usedPercent === undefined ? t.usageUnread : t.usageRead(usedPercent),
      ...(sharedWith?.length
        ? [
            t.sharedWith(
              sharedWith
                .map(({ agent, computer }) => [agent, computer].filter(Boolean).join(' · '))
                .join(', '),
            ),
          ]
        : []),
    ],
    choice: choiceOf(input, result.runtime, result.model, result.quota, passed),
  }
}

function refusal(input: RouteDecisionInput, ids: string[], skipped: string[], failure?: Failure) {
  const t = routeText(input.locale)
  const target = labelOf(input, ids[0] ?? '')
  const others = skipped.length ? t.alternatives(skipped.join(', ')) : ''

  if (failure?.usage) return refuse('usage_limit', t.usage_limit(target, failure.resetsAt) + others)

  return refuse(
    'runtime_unavailable',
    t.runtime_unavailable(target, failure?.failure ?? '') + others,
  )
}

/**
 * Tries the preferred machine, then only those the rule lists that keep the same agent
 * and the same exposure (own computer vs. hosted): a fallback must not change either.
 */
export async function decideRoute(input: RouteDecisionInput): Promise<RouteDecision> {
  const t = routeText(input.locale)
  const { ids, why } = runtimeOrder(input)
  const [preferred = ''] = ids
  const first = input.candidates.get(preferred)
  const spentAccounts = new Set<string>()
  const sharing: RouteCandidate[] = []
  const skipped: string[] = []
  let firstFailure: Failure | undefined

  for (const id of ids) {
    if (id !== preferred && !sameKind(first, input.candidates.get(id))) {
      skipped.push(labelOf(input, id))
      continue
    }
    const result = await attempt(input, id, spentAccounts)

    if ('runtime' in result) {
      if (!firstFailure) return chosen(input, result, why)
      const where = t.fallback(labelOf(input, preferred), firstFailure.failure)

      return chosen(input, result, where, { first, sharing })
    }
    if (result.accountKey && spentAccounts.has(result.accountKey))
      sharing.push(...[input.candidates.get(id) ?? []].flat())
    if (result.accountKey) spentAccounts.add(result.accountKey)
    firstFailure ??= result
  }
  throw refusal(input, ids, skipped, firstFailure)
}
