import { agentExchangesPath } from '../../shared/mexerica/agent-exchanges.ts'
import { AtlasHttpError, callJson } from '../agent/http.ts'

import type { AgentExchange } from '../../shared/mexerica/agent-exchanges.ts'

export const agentExchangeChannels = {
  'mexerica:agentExchangesAvailable': async (_event: unknown, teamId: string) => {
    await callJson('GET', agentExchangesPath(teamId, 'capability'), undefined, 15_000)

    return true
  },
  'mexerica:agentExchange': async (
    _event: unknown,
    teamId: string,
    sessionId: string,
    peerId: string,
  ) => {
    try {
      const path = agentExchangesPath(teamId, sessionId, peerId)

      return (await callJson('GET', path, undefined, 15_000)) as AgentExchange
    } catch (error) {
      if (error instanceof AtlasHttpError && error.status === 404) return null
      throw error
    }
  },
}
