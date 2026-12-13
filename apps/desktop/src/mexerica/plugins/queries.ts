// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { readPluginSnapshot } from './client'

import type { PluginOp } from './contract'

export const pluginKeys = {
  all: (teamId: string, userId: string) =>
    [...queryKeys.team(teamId), 'native-plugins', userId] as const,
  list: (teamId: string, userId: string, sessionId?: string) =>
    [...pluginKeys.all(teamId, userId), sessionId ?? 'all'] as const,
}

export function usePlugins(teamId: string, sessionId?: string, enabled = true) {
  const userId = useCurrentUser()?.id ?? ''
  const query = useQuery(
    {
      queryKey: pluginKeys.list(teamId, userId, sessionId),
      queryFn: () => readPluginSnapshot(teamId, sessionId),
      enabled: enabled && Boolean(userId),
      retry: false,
      refetchInterval: (state) =>
        enabled &&
        state.state.data?.plans.some((plan) => plan.state === 'active' || plan.state === 'draft')
          ? 8_000
          : false,
      refetchIntervalInBackground: false,
    },
    queryClient,
  )
  // Never put credentials, edited prompts or a cross-session response into the mutation cache.
  const [isPending, setPending] = useState(false)
  const [error, setError] = useState(false)
  const mutateAsync = async (operation: PluginOp) => {
    setPending(true)
    setError(false)
    try {
      await window.api.mexericaPlugins(teamId, operation)
    } catch (reason) {
      setError(true)
      throw reason
    } finally {
      await queryClient.invalidateQueries({ queryKey: pluginKeys.all(teamId, userId) })
      setPending(false)
    }
  }

  return { ...query, mutation: { isPending, error, mutateAsync } }
}
