import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import { isMeasured } from '../../../shared/mexerica/disk-space'
import { toast } from '../../components/ui/toast'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { maintenanceText } from './texts'

import type { Maintenance, MaintenanceRun } from '../../../shared/mexerica/specialists'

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

/** The folders with work not sent, when this window is on the measured Mac itself. */
export function useUnsentFolders(deviceId: string, scan: number, measured: boolean) {
  return useQuery(
    {
      queryKey: ['mexerica-maintenance-folders', deviceId, scan],
      queryFn: () => window.api.mexericaMaintenanceFolders(deviceId, scan),
      enabled: measured,
      retry: false,
      gcTime: 0,
    },
    queryClient,
  ).data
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
