/** What an automation with one job per item handled (MEP-1783). */
export const triggerItemsAgentApi = {
  agentTriggerItems: (triggerId: string, teamId?: string) =>
    window.api.agentTriggerItems(triggerId, teamId),
  agentTriggerItemAgain: (triggerId: string, itemId: string, again: boolean, teamId?: string) =>
    window.api.agentTriggerItemAgain(triggerId, itemId, again, teamId),
}
