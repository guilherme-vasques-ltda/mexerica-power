import { config } from '@/config'

export function agentExchangesEnabled(teamId: string) {
  const { enabled, pilot } = config.mexericaAgentExchanges

  return enabled && (pilot.size === 0 || pilot.has(teamId))
}
