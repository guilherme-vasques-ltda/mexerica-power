// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Why a delegated step runs on the AI it runs on, as data the app says in the person's language,
// and what the last valid usage reading of that AI said.
import { usedUp, windowsOf } from '@/lib/claude-code-preview/runtime-quota-shape'

import { nameOf } from './routing-names'

import type { CandidateQuota, RouteCandidate, RouteDecisionInput } from './routing-decide'
import type { RuntimeInstance } from '@/lib/claude-code-preview/runtime-instances'
import type { RuntimeQuota } from '@/lib/claude-code-preview/runtime-quota-shape'

/** `step`: asked for in the step. `rule`: the owner's order. `own`: the Bot's. `fallback`: the
 *  next one the owner's order allows, because the first could not run. */
export type RouteWhy = 'step' | 'rule' | 'own' | 'fallback'

/** An AI by its parts; `account` is the name the person gave to an added one. */
export type AiName = { agent: string; account?: string; computer?: string }

export type RouteChoice = {
  ai: AiName
  model?: string
  why: RouteWhy
  /** The first of the order, when a fallback took its place and it is still listed. */
  insteadOf?: AiName
  /** The AIs passed over because they spend one limit and it ran out. */
  spentTogether?: AiName[]
  /** How much of its plan was used, in percent; absent without a valid reading. */
  usedPercent?: number
  /** The person's other AIs that spend the same plan. */
  sharedWith?: AiName[]
}

/** An older reading no longer says how much is used now. */
export const USAGE_VALID_MS = 60 * 60 * 1000
const MAX_SHARED = 4

/** What one reading still proves at `now`: a window that already reset proves nothing. */
export function readUsage(
  quota: RuntimeQuota | undefined,
  model: string | undefined,
  now: Date,
): Pick<CandidateQuota, 'spent' | 'usedPercent'> {
  if (!quota) return {}
  const windows = quota.windows.filter(({ resetsAt }) => {
    const at = resetsAt ? Date.parse(resetsAt) : NaN

    return Number.isNaN(at) || at > now.getTime()
  })
  const current = { ...quota, windows }
  const spent = usedUp(current, model)

  if (spent) return { spent }
  const own = windowsOf(current, model)
  const fresh = now.getTime() - Date.parse(quota.fetchedAt) <= USAGE_VALID_MS

  return quota.available && fresh && own.length && !quota.onCredits
    ? { usedPercent: Math.round(Math.max(...own.map((window) => window.usedPercent))) }
    : {}
}

/** The person's other AIs signed in to the same account: their limit runs out together. */
export function sharedWith(
  instances: Map<string, RuntimeInstance>,
  id: string,
  accountKey: string | undefined,
): AiName[] {
  if (!accountKey) return []

  return [...instances.values()]
    .filter((instance) => instance.id !== id && instance.local?.accountKey === accountKey)
    .map(nameOf)
    .slice(0, MAX_SHARED)
}

/** What the order named before the chosen one, and the ones left out for sharing its spent limit. */
export type PassedOver = { first?: RouteCandidate; sharing: RouteCandidate[] }

const aiName = ({ agent, account, computer, label }: RouteCandidate): AiName => ({
  agent: agent ?? label,
  ...(account ? { account } : {}),
  ...(computer ? { computer } : {}),
})

export function choiceOf(
  { step, policy, bot }: RouteDecisionInput,
  runtime: RouteCandidate,
  model: string | undefined,
  quota: CandidateQuota,
  passed?: PassedOver,
): RouteChoice {
  const ruled = Boolean(policy?.runtimeIds?.length || policy?.model || policy?.models?.length)
  const chosen: RouteWhy = step.runtimeId || step.model ? 'step' : ruled ? 'rule' : 'own'
  const named = model ?? (runtime.id === bot.runtimeId ? bot.model : undefined)

  return {
    ai: aiName(runtime),
    ...(named ? { model: named } : {}),
    why: passed ? 'fallback' : chosen,
    ...(passed?.first ? { insteadOf: aiName(passed.first) } : {}),
    ...(passed?.first && passed.sharing.length
      ? { spentTogether: [passed.first, ...passed.sharing].map(aiName) }
      : {}),
    ...(quota.usedPercent === undefined ? {} : { usedPercent: quota.usedPercent }),
    ...(quota.sharedWith?.length ? { sharedWith: quota.sharedWith } : {}),
  }
}
