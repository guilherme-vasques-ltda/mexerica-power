import { queryOptions } from '@tanstack/react-query'

/** Whether the server offers this catalog; the Skills page and the Marketplace share the answer. */
export function discoverCapabilityQuery(teamId: string) {
  return queryOptions({
    queryKey: ['team', teamId, 'mexerica-skills-discover-capabilities'] as const,
    queryFn: () => window.api.mexericaSkillsDiscoverCapabilities(teamId),
    staleTime: 5 * 60 * 1000,
    retry: false,
  })
}
