import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo } from 'react'

import type { SkillScope } from '../../api'
import type { SkillLink } from './contract'

const linksKey = (teamId: string, scope: SkillScope) =>
  ['team', teamId, 'mexerica-skill-links', scope] as const

function capabilityQuery(teamId: string) {
  return queryOptions({
    queryKey: ['team', teamId, 'mexerica-skill-link-capabilities'] as const,
    queryFn: () => window.api.mexericaSkillLinkCapabilities(teamId),
    staleTime: 5 * 60 * 1000,
    retry: false,
  })
}

/** The skills of this team and tab that are linked to GitHub, when the server offers links. */
export function useSkillLinks(teamId: string, scope: SkillScope) {
  const queryClient = useQueryClient()
  const offered = useQuery(capabilityQuery(teamId)).data === true
  const links = useQuery({
    queryKey: linksKey(teamId, scope),
    queryFn: () => window.api.mexericaSkillLinks(teamId, scope),
    // The server checks the sources every few hours; this only picks up what it found.
    refetchInterval: 30 * 60 * 1000,
    enabled: offered,
  })
  const byName = useMemo(
    () => new Map<string, SkillLink>((links.data ?? []).map((link) => [link.name, link])),
    [links.data],
  )

  return {
    offered,
    byName,
    refresh: () => queryClient.invalidateQueries({ queryKey: linksKey(teamId, scope) }),
  }
}
