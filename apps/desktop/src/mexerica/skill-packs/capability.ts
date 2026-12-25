import { queryOptions } from '@tanstack/react-query'

/** Whether the server offers this catalog; the Skills page and the Marketplace share the answer. */
export function packsCapabilityQuery(teamId: string) {
  return queryOptions({
    queryKey: ['team', teamId, 'mexerica-skill-pack-capabilities'] as const,
    queryFn: () => window.api.mexericaSkillPackCapabilities(teamId),
    staleTime: 5 * 60 * 1000,
    retry: false,
  })
}
