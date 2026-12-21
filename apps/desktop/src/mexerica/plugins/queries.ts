// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { readPluginCatalog, readPluginSnapshot } from './client'
import { saveRefusal } from './save-error'

import type { PluginOp } from './contract'
import type { SaveRefusal } from './save-error'

export const pluginKeys = {
  all: (teamId: string, userId: string) =>
    [...queryKeys.team(teamId), 'native-plugins', userId] as const,
  list: (teamId: string, userId: string, sessionId?: string) =>
    [...pluginKeys.all(teamId, userId), sessionId ?? 'all'] as const,
}

/** The platform catalog; the Plugins page shows it only when the server announces it. */
export function usePluginCatalog(teamId: string, enabled = true) {
  const userId = useCurrentUser()?.id ?? ''

  return useQuery(
    {
      queryKey: [...pluginKeys.all(teamId, userId), 'catalog'] as const,
      queryFn: () => readPluginCatalog(teamId),
      enabled: enabled && Boolean(userId),
      retry: false,
      staleTime: 60_000,
    },
    queryClient,
  )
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
  // Only the server's own reason (code and text) is kept, never the request.
  const [refusal, setRefusal] = useState<SaveRefusal>()
  const mutateAsync = async (operation: PluginOp) => {
    setPending(true)
    setError(false)
    setRefusal(undefined)
    try {
      await window.api.mexericaPlugins(teamId, operation)
    } catch (reason) {
      setError(true)
      setRefusal(saveRefusal(reason))
      throw reason
    } finally {
      await queryClient.invalidateQueries({ queryKey: pluginKeys.all(teamId, userId) })
      setPending(false)
    }
  }

  return { ...query, mutation: { isPending, error, refusal, mutateAsync } }
}
