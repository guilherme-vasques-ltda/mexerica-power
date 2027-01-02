import { queryOptions, useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'

import { api } from '../../api'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'
import { runtimeAllows } from '../../lib/runtimeExecution'

import { NO_QUEUE_CAPABILITIES } from './contract'
import { rememberQueueCapabilities } from './queue-first'

import type { QueueCapabilities } from './contract'
import type { RuntimeExecution } from '../../lib/runtimeExecution'

const CAPABILITIES_MS = 5 * 60 * 1000

export function queueCapabilitiesQuery(userId: string | undefined) {
  return queryOptions({
    queryKey: ['user', userId, 'mexerica-queue-capabilities'] as const,
    queryFn: () => api.mexericaQueueCapabilities(),
    staleTime: CAPABILITIES_MS,
    refetchInterval: CAPABILITIES_MS,
    retry: false,
    enabled: Boolean(userId),
  })
}

/** What the signed-in server announces for the message queue; all off until it says otherwise. */
export function useQueueCapabilities(): QueueCapabilities {
  const user = useCurrentUser()
  const capabilities = useQuery(queueCapabilitiesQuery(user?.id)).data ?? NO_QUEUE_CAPABILITIES

  useEffect(() => {
    rememberQueueCapabilities(capabilities)
  }, [capabilities])

  return capabilities
}

/** Whether the server is retiring Mexerica Engine; read on screens that may have no provider. */
export function useEngineRemoval(): boolean {
  const user = useCurrentUser()
  const { data } = useQuery(queueCapabilitiesQuery(user?.id), queryClient)

  return data?.engineRemoval === true
}

/** The composer's Send steers into the running turn, unless the server queues sends first. */
export function useSteersOnSend(runtimeState: RuntimeExecution | undefined): boolean {
  const { queueFirst } = useQueueCapabilities()

  return (
    !queueFirst && runtimeAllows(runtimeState, 'steer') && !runtimeAllows(runtimeState, 'reply')
  )
}
