import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import type { ResourceRow } from '../../../shared/mexerica/resource-monitor'

export function useMonitorOffer(user: string) {
  return useQuery({
    queryKey: ['account', user, 'bot-resource-monitor'],
    enabled: Boolean(user),
    queryFn: () => window.api.resourceMonitorAvailable(),
    staleTime: 30_000,
    retry: false,
  })
}

export function useResourceMonitor(team: string, active: boolean, refresh: number) {
  const [rows, setRows] = useState<ResourceRow[] | null>()
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!active) return
    const lifecycle = new AbortController()
    let pending = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const visible = () => !lifecycle.signal.aborted && document.visibilityState === 'visible'
    const later = () => {
      if (visible()) timer = setTimeout(update, 3_000)
    }
    const sample = async () => {
      if (!visible() || pending) return
      pending = true
      try {
        const result = await window.api.resourceMonitorList(team)

        if (!lifecycle.signal.aborted) {
          setRows(result)
          setFailed(false)
        }
      } catch {
        if (!lifecycle.signal.aborted) setFailed(true)
      } finally {
        pending = false
        later()
      }
    }
    const update = () => {
      clearTimeout(timer)
      void sample()
    }

    document.addEventListener('visibilitychange', update)
    update()

    return () => {
      lifecycle.abort()
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', update)
    }
  }, [team, active, refresh])

  return { rows, failed }
}
