/** Agents Mexerica reaches through their official API with the person's own key. */
export const agentProviders = {
  capy: { label: 'Capy' },
  devin: { label: 'Devin' },
} as const
export type AgentProviderId = keyof typeof agentProviders
export const isAgentProvider = (value: unknown): value is AgentProviderId =>
  value === 'capy' || value === 'devin'
export type AgentRemote = { id: string; name: string; description?: string }
