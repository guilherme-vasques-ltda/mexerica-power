// MEP-2722: what the app and the server agree on for a request whose plan the person approves first.
export type PlanStage = 'planning' | 'waiting' | 'approved' | 'abandoned'
export type PlanFirst = { stage: PlanStage; version: number }
export type PlanDecision = 'approve' | 'abandon'
export type PlanDecisionResult = 'done' | 'changed' | 'failed'

const STAGES: ReadonlySet<unknown> = new Set(['planning', 'waiting', 'approved', 'abandoned'])

/** The plan of a conversation, or null; anything strange is no plan at all. */
export function parsePlanFirst(value: unknown): PlanFirst | null {
  const plan = (value as { plan?: { stage?: unknown; version?: unknown } | null } | null)?.plan

  return plan && STAGES.has(plan.stage) && Number.isInteger(plan.version)
    ? { stage: plan.stage as PlanStage, version: plan.version as number }
    : null
}

const PROVIDERS: ReadonlySet<string> = new Set(['claude-code', 'codex', 'opencode'])

/** The AIs whose lock was built and tried; the option does not show on any other. */
export const offersPlanFirst = (provider: string | undefined): boolean =>
  provider !== undefined && PROVIDERS.has(provider)
