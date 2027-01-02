import { isNetworkError } from '../../src/api/errors.ts'
import { readPlan } from '../../src/mexerica/task-plan/contract.ts'
import { agentAccount, AtlasHttpError, callJson } from '../agent/http.ts'

import { appWindow } from './app-window.ts'

import type { PlanRequest } from '../../src/mexerica/task-plan/contract.ts'
import type { IpcMainInvokeEvent } from 'electron'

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
    if (error instanceof AtlasHttpError) {
      const { status } = error

      if (status === (change ? 409 : 404)) return null
      if ([401, 403, 404].includes(status)) return 'unavailable'
      if (!change && (status === 408 || status === 429 || status >= 500)) return 'retry'
    } else if (!change && isNetworkError(error)) {
      return 'retry'
    }
    throw error
  }
}

export const taskPlanChannels = {
  'agent:mexericaTaskPlan': async (event: IpcMainInvokeEvent, ...args: Parameters<PlanRequest>) =>
    appWindow(event) ? requestTaskPlan(...args) : 'unavailable',
}
