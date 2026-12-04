import { useMutation, useQuery } from '@tanstack/react-query'

import { api } from '../api'
import { toast } from '../components/ui/toast'
import { t } from '../i18n'
import { queryClient } from '../lib/query/client'
import { queryKeys } from '../lib/query/keys'

import type { ConnectionPolicyChange } from './connection-policy-contract'

const policyKey = (teamId: string, botId: string) =>
  [...queryKeys.team(teamId), 'connection-policies', botId] as const

export function useConnectionPolicies(teamId: string, botId: string, enabled: boolean) {
  const result = useQuery(
    {
      queryKey: policyKey(teamId, botId),
      queryFn: () => api.atlasConnectionPolicies(teamId, botId),
      enabled,
    },
    queryClient,
  )

  return enabled ? result.data : undefined
}

export function useConnectionPolicyChange(teamId: string, botId: string) {
  return useMutation(
    {
      mutationFn: (change: ConnectionPolicyChange) =>
        api.atlasWriteConnectionPolicy(teamId, change),
      onError: (err) => toast.apiError(t('Could not save connection permissions'), err),
      onSettled: () => queryClient.invalidateQueries({ queryKey: policyKey(teamId, botId) }),
    },
    queryClient,
  )
}
