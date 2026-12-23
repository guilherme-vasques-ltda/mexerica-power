import { useQuery } from '@tanstack/react-query'

import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import type { StatusRules } from './StatusControls'

const statusRulesKey = (teamId: string, bot: string) =>
  [...queryKeys.team(teamId), 'mexerica-plan-status', bot] as const

export const refreshStatusRules = (teamId: string, bot: string) =>
  queryClient.invalidateQueries({ queryKey: statusRulesKey(teamId, bot) })

/** What the Bot's owner allowed for a while; undefined while nothing is allowed. */
export function useStatusRules(teamId: string, bot: string, owned: boolean) {
  const { data } = useQuery(
    {
      queryKey: statusRulesKey(teamId, bot),
      queryFn: () => window.api.mexericaPlanStatusRules(teamId, bot),
      enabled: owned,
      staleTime: 0,
      refetchInterval: 30_000,
      retry: false,
    },
    queryClient,
  )

  if (!data?.length) return
  const rules: StatusRules = {
    rules: data,
    async revoke(id) {
      const revoked = await window.api.mexericaRevokePlanStatus(teamId, bot, id)

      await refreshStatusRules(teamId, bot)

      return revoked
    },
  }

  return rules
}
