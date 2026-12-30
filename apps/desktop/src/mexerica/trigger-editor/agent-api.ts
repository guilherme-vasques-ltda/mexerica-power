/** What an automation with one job per item handled (MEP-1783). */
export const triggerItemsAgentApi = {
  agentTriggerItems: (triggerId: string, teamId?: string) =>
    window.api.agentTriggerItems(triggerId, teamId),
  agentTriggerQuote: (triggerId: string, itemId: string, versionId: string, teamId: string) =>
    window.api.agentTriggerQuote(triggerId, itemId, versionId, teamId),
  agentTriggerItemAgain: (triggerId: string, itemId: string, again: boolean, teamId?: string) =>
    window.api.agentTriggerItemAgain(triggerId, itemId, again, teamId),
}
