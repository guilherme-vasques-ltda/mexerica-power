import type { RoutePolicy, RouteRuntime, RouteView } from './types.ts'

export type RouteDraft = {
  runtimeIds: string[]
  model: string
  maxRuns: string
  maxCost: string
  summary: string
  capabilities: string
}

export type SetDraft = (draft: RouteDraft) => void

const numberText = (value: number | undefined) => (value ? String(value) : '')

export function draftOf(view: RouteView): RouteDraft {
  const policy = view.policy

  return {
    runtimeIds: policy?.runtimeIds ?? [],
    model: policy?.model ?? '',
    maxRuns: numberText(policy?.maxRunsPerMonth),
    maxCost: numberText(policy?.maxCostUsdPerMonth),
    summary: policy?.summary ?? '',
    capabilities: policy?.capabilities?.join('\n') ?? '',
  }
}

/** A whole run count of at least one, or nothing. */
function runLimit(text: string): number | undefined {
  if (!text) return undefined
  const runs = Number(text)

  return Number.isInteger(runs) && runs >= 1 ? runs : undefined
}

/** A spend of at least one cent, or nothing. */
function costLimit(text: string): number | undefined {
  if (!text) return undefined
  const cost = Number(text)

  return Number.isFinite(cost) && cost >= 0.01 ? cost : undefined
}

/** The parts of the saved policy this editor does not show, kept as they are. */
function carried(previous: RouteView['policy']): RoutePolicy {
  const policy: RoutePolicy = {}

  if (previous?.models?.length) policy.models = previous.models
  if (previous?.effort) policy.effort = previous.effort

  return policy
}

export function routeCapabilities(value: string): string[] | null {
  const tags = [
    ...new Set(
      value
        .split(/\r?\n/u)
        .map((tag) => tag.trim())
        .filter(Boolean),
    ),
  ]

  return tags.length <= 12 && tags.every((tag) => tag.length <= 40) ? tags : null
}

/** The policy a draft writes; fields left empty are left out, so the Bot's own setting holds. */
export function policyOf(draft: RouteDraft, previous: RouteView['policy']): RoutePolicy {
  const policy = carried(previous)
  const model = draft.model.trim()
  const summary = draft.summary.trim()
  const maxRunsPerMonth = runLimit(draft.maxRuns)
  const maxCostUsdPerMonth = costLimit(draft.maxCost)
  const tags =
    draft.capabilities === (previous?.capabilities?.join('\n') ?? '')
      ? previous?.capabilities
      : routeCapabilities(draft.capabilities)

  if (draft.runtimeIds.length) policy.runtimeIds = draft.runtimeIds.slice(0, 8)
  if (model) policy.model = model
  if (maxRunsPerMonth !== undefined) policy.maxRunsPerMonth = maxRunsPerMonth
  if (maxCostUsdPerMonth !== undefined) policy.maxCostUsdPerMonth = maxCostUsdPerMonth
  if (summary) policy.summary = summary.slice(0, 200)
  if (tags?.length) policy.capabilities = tags

  return policy
}

/** A computer's name, or its id when it has none. */
export const runtimeName = (runtime: Pick<RouteRuntime, 'label' | 'runtimeId'>) =>
  runtime.label === '' ? runtime.runtimeId : runtime.label
