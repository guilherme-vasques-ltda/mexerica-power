import type {
  PlanDecision,
  PlanDecisionResult,
  PlanFirst,
} from '../../../shared/mexerica/plan-first'

/** The window calls for a plan that waits for the person (MEP-2722), asked of main. */
export type PlanFirstWindowApi = {
  mexericaPlanFirst(sessionId: string, teamId?: string): Promise<PlanFirst | null>
  mexericaDecidePlanFirst(
    sessionId: string,
    decision: PlanDecision,
    version: number,
    teamId?: string,
  ): Promise<PlanDecisionResult>
}
