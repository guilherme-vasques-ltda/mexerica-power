import * as agent from '../agent'

export const agentTriggerChannels = {
  'agent:readRoutineAgenda': (_e: unknown, ...args: Parameters<typeof agent.readRoutineAgenda>) =>
    agent.readRoutineAgenda(...args),
  'agent:chooseRoutineAgenda': (
    _e: unknown,
    ...args: Parameters<typeof agent.chooseRoutineAgenda>
  ) => agent.chooseRoutineAgenda(...args),
  'agent:listTriggers': (_e: unknown, teamId?: string, targetSessionId?: string) =>
    agent.listAgentTriggers(teamId, targetSessionId),
  'agent:getTrigger': (_e: unknown, triggerId: string, teamId?: string) =>
    agent.getAgentTrigger(triggerId, teamId),
  'agent:updateTrigger': (
    _e: unknown,
    triggerId: string,
    patch: agent.UpdateAgentTriggerInput,
    teamId?: string,
  ) => agent.updateAgentTrigger(triggerId, patch, teamId),
  'agent:createTrigger': (_e: unknown, input: agent.CreateAgentTriggerInput, teamId: string) =>
    agent.createAgentTrigger(input, teamId),
  'agent:runTrigger': (_e: unknown, triggerId: string, requestId: string, teamId?: string) =>
    agent.runAgentTrigger(triggerId, requestId, teamId),
  'agent:triggerItems': (_e: unknown, triggerId: string, teamId?: string) =>
    agent.agentTriggerItems(triggerId, teamId),
  'agent:triggerQuote': (
    _e: unknown,
    triggerId: string,
    itemId: string,
    versionId: string,
    teamId: string,
  ) => agent.agentTriggerQuote(triggerId, itemId, versionId, teamId),
  'agent:triggerItemAgain': (
    _e: unknown,
    triggerId: string,
    itemId: string,
    again: boolean,
    teamId?: string,
  ) => agent.agentTriggerItemAgain(triggerId, itemId, again, teamId),
} as const
