import * as agent from '../agent'

export const agentTriggerChannels = {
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
  'agent:deleteTrigger': (_e: unknown, triggerId: string, teamId?: string) =>
    agent.deleteAgentTrigger(triggerId, teamId),
} as const
