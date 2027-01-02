import { useMutation, useQuery } from '@tanstack/react-query'

import { api } from '../api'
import { toast } from '../components/ui/toast'
import { t } from '../i18n'
import { queryClient } from '../lib/query/client'
import { queryKeys } from '../lib/query/keys'

import type { ConnectionPolicyChange } from './connection-policy-contract'

export const connectionPolicyKey = (teamId: string, botId: string) =>
  [...queryKeys.team(teamId), 'connection-policies', botId] as const

export function useConnectionPolicies(teamId: string, botId: string, enabled: boolean) {
  const result = useQuery(
    {
      queryKey: connectionPolicyKey(teamId, botId),
      queryFn: () => api.atlasConnectionPolicies(teamId, botId),
      enabled,
    },
    queryClient,
  )

  return enabled ? result.data : undefined
}

/** Writes at most this many choices at once when one click changes many connections. */
const PARALLEL_WRITES = 4

/**
 * Saves one or many connections' choices, each with its own revision, as the server takes them one
 * at a time; every write is tried, the first failure is shown, and the list is read once after.
 */
export function useConnectionPolicyChange(teamId: string, botId: string) {
  return useMutation(
    {
      mutationFn: async (changes: ConnectionPolicyChange[]) => {
        const queue = [...changes]
        const failures: unknown[] = []
        const worker = async () => {
          for (let change = queue.shift(); change; change = queue.shift()) {
            await api.atlasWriteConnectionPolicy(teamId, change).catch((err: unknown) => {
              failures.push(err)
            })
          }
        }

        await Promise.all(Array.from({ length: Math.min(PARALLEL_WRITES, queue.length) }, worker))
        if (failures.length) throw failures[0]
      },
      onError: (err) => toast.apiError(t('Could not save connection permissions'), err),
      onSettled: () =>
        queryClient.invalidateQueries({ queryKey: connectionPolicyKey(teamId, botId) }),
    },
    queryClient,
  )
}
