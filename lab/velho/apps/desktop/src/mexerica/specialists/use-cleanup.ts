import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { isMeasured } from '../../../shared/mexerica/disk-space'
import { queryClient } from '../../lib/query/client'

import type { DiskAreaId, DiskReport } from '../../../shared/mexerica/disk-space'

/**
 * What of the list on screen the person may approve removing. Everything offered starts marked: it
 * is only what tools make again. The approval itself is asked by the system, outside this window.
 */
export function useCleanup(teamId: string, deviceId: string, report: DiskReport | undefined) {
  const [unmarked, setUnmarked] = useState<ReadonlySet<DiskAreaId>>(new Set())
  const scan = report?.scan ?? 0
  const { data } = useQuery(
    {
      queryKey: ['mexerica-maintenance-ready', deviceId, scan],
      queryFn: () => window.api.mexericaMaintenanceReady(deviceId, scan),
      enabled: report !== undefined && isMeasured(report),
      retry: false,
      gcTime: 0,
    },
    queryClient,
  )
  const ready = data ?? {}
  const offered = (report?.items ?? []).flatMap(({ id }) => {
    const bytes = ready[id]

    return bytes ? [{ id, bytes }] : []
  })
  const marked = offered.filter(({ id }) => !unmarked.has(id))
  const cleanup = useMutation(
    {
      mutationFn: () =>
        window.api.mexericaMaintenanceClean(
          teamId,
          deviceId,
          scan,
          marked.map(({ id }) => id),
        ),
    },
    queryClient,
  )

  return {
    /** The list was measured on another computer, where the window has to be opened. */
    elsewhere: data === null,
    ready,
    marked: new Set(marked.map(({ id }) => id)),
    bytes: marked.reduce((sum, each) => sum + each.bytes, 0),
    mark: (id: DiskAreaId, on: boolean) => {
      const next = new Set(unmarked)

      if (on) next.delete(id)
      else next.add(id)
      setUnmarked(next)
    },
    cleanup,
  }
}

export type CleanupState = ReturnType<typeof useCleanup>
