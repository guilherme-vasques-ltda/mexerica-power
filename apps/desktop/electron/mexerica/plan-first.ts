// The plan a request waits on (MEP-2722): talks to /agent/conversations/:id/mexerica-plan-first in main.
import { parsePlanFirst } from '../../shared/mexerica/plan-first.ts'
import { AtlasHttpError, callJson, teamQuery } from '../agent/http.ts'

import type {
  PlanDecision,
  PlanDecisionResult,
  PlanFirst,
} from '../../shared/mexerica/plan-first.ts'

const route = (sessionId: string, teamId?: string) =>
  `/agent/conversations/${encodeURIComponent(sessionId)}/mexerica-plan-first${teamQuery(teamId)}`

export async function readPlanFirst(sessionId: string, teamId?: string): Promise<PlanFirst | null> {
  try {
    return parsePlanFirst(await callJson('GET', route(sessionId, teamId)))
  } catch (error) {
    // An older server has no plans; any other failure keeps what the screen shows.
    if (error instanceof AtlasHttpError && error.status === 404) return null
    throw error
  }
}

export async function decidePlanFirst(
  sessionId: string,
  decision: PlanDecision,
  version: number,
  teamId?: string,
): Promise<PlanDecisionResult> {
  try {
    await callJson('POST', route(sessionId, teamId), { decision, version })

    return 'done'
  } catch (error) {
    return error instanceof AtlasHttpError && error.code === 'plan_first_changed'
      ? 'changed'
      : 'failed'
  }
}

export const planFirstChannels = {
  'agent:mexericaPlanFirst': (_e: unknown, sessionId: string, teamId?: string) =>
    readPlanFirst(sessionId, teamId),
  'agent:mexericaDecidePlanFirst': (
    _e: unknown,
    sessionId: string,
    decision: string,
    version: number,
    teamId?: string,
  ): Promise<PlanDecisionResult> =>
    decision === 'approve' || decision === 'abandon'
      ? decidePlanFirst(sessionId, decision, version, teamId)
      : Promise.resolve('failed'),
}
