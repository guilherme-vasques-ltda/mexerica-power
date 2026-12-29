import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import { isMeasured } from '../../../shared/mexerica/disk-space'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { useServerOffer } from '../server-offer'

import { MaintenanceDialog } from './MaintenanceDialog'
import { maintenanceText } from './texts'

import type { Maintenance, MaintenanceRun } from '../../../shared/mexerica/specialists'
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

/** A Mac that drops for a moment is asked again this many times before the analysis fails. */
const RETRIES = 3
const RETRY_MS = 2000

const pause = () =>
  new Promise((resolve) => {
    setTimeout(resolve, RETRY_MS)
  })

/** Follows an analysis to its end, handing over what is known at each step. */
export function useSpaceAnalysis(teamId: string, deviceId: string) {
  const [part, setPart] = useState<MaintenanceRun>()
  const open = useRef(true)

  useEffect(() => {
    open.current = true

    return () => {
      open.current = false
    }
  }, [])
  const analysis = useMutation(
    {
      mutationFn: async () => {
        let run: MaintenanceRun | undefined
        let failures = 0

        setPart(undefined)
        while (open.current && !(run && isMeasured(run.report))) {
          try {
            run = await window.api.mexericaMaintenanceAnalyze(teamId, deviceId, run?.report.scan)
            failures = 0
            setPart(run)
          } catch (error) {
            failures += 1
            // Before the first answer the person is told at once why there is none.
            if (!run || failures > RETRIES) throw error
            await pause()
          }
        }

        return run
      },
      onSuccess: (run) => {
        if (!run || !isMeasured(run.report)) return
        queryClient.setQueryData<Maintenance>(
          keyOf(teamId),
          (old) => old && { ...old, runs: [run, ...old.runs.filter(({ id }) => id !== run.id)] },
        )
      },
    },
    queryClient,
  )

  return { analysis, part }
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
