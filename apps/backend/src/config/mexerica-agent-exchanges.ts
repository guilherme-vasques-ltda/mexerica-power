import { bool, optionalList } from './env'

export function mexericaAgentExchangesConfig() {
  return {
    // Reads only what the conversations already keep; set false to hide the view.
    enabled: bool('MEXERICA_AGENT_EXCHANGES_ENABLED', true),
    // Empty by default. When set, only these team ids see it.
    pilot: new Set(optionalList('MEXERICA_AGENT_EXCHANGES_PILOT')),
  }
}
