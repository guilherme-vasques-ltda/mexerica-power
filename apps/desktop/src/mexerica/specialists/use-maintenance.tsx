import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { useServerOffer } from '../server-offer'

import { MaintenanceDialog } from './MaintenanceDialog'
import { maintenanceText } from './texts'

import type { Maintenance } from '../../../shared/mexerica/specialists'
import type { AgentDevice } from '../../api/device-types'

const keyOf = (teamId: string) => [...queryKeys.team(teamId), 'mexerica-maintenance'] as const

export function useMaintenance(teamId: string) {
  return useQuery(
    {
      queryKey: keyOf(teamId),
      queryFn: () => window.api.mexericaMaintenance(teamId),
      retry: false,
      staleTime: 0,
    },
    queryClient,
  )
}

export function useMaintenanceSwitch(teamId: string) {
  return useMutation(
    {
      mutationFn: (on: boolean) => window.api.mexericaMaintenanceSet(teamId, on),
      onSuccess: (on) =>
        queryClient.setQueryData<Maintenance>(keyOf(teamId), (old) => old && { ...old, on }),
      onError: () => toast.error(maintenanceText.saveFailed()),
    },
    queryClient,
  )
}

export function useSpaceAnalysis(teamId: string, deviceId: string) {
  return useMutation(
    {
      mutationFn: () => window.api.mexericaMaintenanceAnalyze(teamId, deviceId),
      onSuccess: (run) =>
        queryClient.setQueryData<Maintenance>(
          keyOf(teamId),
          (old) => old && { ...old, runs: [run, ...old.runs] },
        ),
    },
    queryClient,
  )
}

/**
 * What a full Mac offers: the Maintenance Bot's window, opened where the person is. Only on their
 * own Mac, and only where the server announces the Bot.
 */
export function useSeeSpace(teamId: string, device: AgentDevice | undefined) {
  const user = useCurrentUser()
  const own =
    device?.platform === 'darwin' && !device.box && Boolean(user) && device.ownerUserId === user?.id
  const offered = useServerOffer(
    'mexerica-maintenance-offer',
    () => window.api.mexericaMaintenanceOffer(),
    own && Boolean(teamId),
  )
  const [open, setOpen] = useState(false)
  const available = own && offered === true

  return {
    see: available ? () => setOpen(true) : undefined,
    dialog: available && open && (
      <MaintenanceDialog teamId={teamId} device={device} onClose={() => setOpen(false)} />
    ),
  }
}
