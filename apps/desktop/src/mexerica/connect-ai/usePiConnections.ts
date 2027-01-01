import { useQuery } from '@tanstack/react-query'

import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { RUNTIME_INSTANCES_CHANGED } from '../../hooks/useRuntimeInstances'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { useEngineRemoval } from '../queue/state'

import type { PiConnections, PiSetup } from '../../../shared/mexerica/pi-connections'

const NONE: PiConnections = { runtimeId: null, connections: [] }

/** This computer's connections by key that its own agent keeps, and what changes them. */
export function usePiConnections(teamId?: string) {
  const userId = useCurrentUser()?.id
  const { data = NONE, refetch } = useQuery(
    {
      queryKey: ['user', userId, 'pi-connections'] as const,
      queryFn: async () => (await window.api.piConnections?.()) ?? NONE,
      enabled: Boolean(userId),
      staleTime: 15_000,
      retry: false,
    },
    queryClient,
  )

  /** Runs one change and reads the list again; false once its failure was shown. */
  const change = async (failure: string, work: () => Promise<unknown> | undefined) => {
    try {
      await work()

      return true
    } catch (cause) {
      toast.apiError(failure, cause, { fallback: t('Try again in a moment.') })

      return false
    } finally {
      await refetch()
      window.dispatchEvent(new Event(RUNTIME_INSTANCES_CHANGED))
    }
  }

  /** Connects one card; the runtime it runs on, or undefined once its failure was shown. */
  const connect = async (setup: PiSetup) => {
    let runtimeId: string | undefined
    const failure = t('Could not connect {name}', { name: setup.label })
    const saved = await change(failure, async () => {
      runtimeId = (await window.api.piConnect?.(setup))?.runtimeId
    })

    return saved ? runtimeId : undefined
  }

  // A new key goes to this computer's own agent; without one, to the engine inside the app,
  // unless the engine is being retired.
  const engineRemoval = useEngineRemoval()
  const takesKeys = engineRemoval || Boolean(data.runtimeId)

  return { ...data, teamId, change, connect, engineRemoval, takesKeys }
}
