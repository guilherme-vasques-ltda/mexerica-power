import { requirePathId } from '../atlas/request-path.ts'

import { callJson, teamQuery } from './http.ts'

import type { Plan } from '../../shared/types/plan-types.ts'

export async function getPlan(planId: string, teamId?: string): Promise<Plan> {
  return callJson<Plan>(
    'GET',
    `/agent/plans/${requirePathId(planId, 'planId')}${teamQuery(teamId)}`,
  )
}
