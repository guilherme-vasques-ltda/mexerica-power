import { readPlan } from '../../src/mexerica/task-plan/contract.ts'
import { agentAccount, AtlasHttpError, callJson } from '../agent/http.ts'

import type { PlanRequest } from '../../src/mexerica/task-plan/contract.ts'

const segment = (id: string) => {
  if (typeof id !== 'string' || !/^[\w:-][\w.:-]{0,127}$/u.test(id)) throw new Error('Invalid task')

  return encodeURIComponent(id)
}

export const requestTaskPlan: PlanRequest = async ({ userId, teamId, sessionId }, change) => {
  const account = await agentAccount()

  if (!userId || account.userId !== userId) throw new Error('Account changed')
  const path = `/teams/${segment(teamId)}/mexerica-task-plans/${segment(sessionId)}`

  try {
    return readPlan(await callJson(change ? 'POST' : 'GET', path, change, 15_000, account))
  } catch (error) {
    // Older servers have no plans for tasks. A stale write always requires a fresh read.
    if (error instanceof AtlasHttpError && error.status === (change ? 409 : 404)) return null
    throw error
  }
}

export const taskPlanChannels = {
  'agent:mexericaTaskPlan': (_event: unknown, ...args: Parameters<PlanRequest>) =>
    requestTaskPlan(...args),
}
