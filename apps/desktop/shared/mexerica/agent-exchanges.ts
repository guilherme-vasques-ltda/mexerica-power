export type AgentExchangeState = 'delivered' | 'undelivered' | 'unconfirmed'

export type AgentExchangeEntry = {
  messageId: string
  from: string
  to: string
  sentAt: string
  state: AgentExchangeState
  text: string
  /** Where it can be read in a conversation. */
  at: { sessionId: string; messageId: string; index: number }
}

export type AgentExchange = {
  conversations: { sessionId: string; title: string }[]
  entries: AgentExchangeEntry[]
}

export type AgentExchangesWindowApi = {
  /** Fails on a server without the view, or with it switched off. */
  mexericaAgentExchangesAvailable(teamId: string): Promise<boolean>
  /** Null when the exchange is not this account's to read. */
  mexericaAgentExchange(
    teamId: string,
    sessionId: string,
    peerId: string,
  ): Promise<AgentExchange | null>
}

export const agentExchangesPath = (teamId: string, ...rest: string[]) =>
  `/teams/${encodeURIComponent(teamId)}/agent-exchanges/${rest.map(encodeURIComponent).join('/')}`
