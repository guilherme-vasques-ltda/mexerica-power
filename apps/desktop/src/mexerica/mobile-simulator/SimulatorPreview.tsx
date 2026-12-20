// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { RotateCw } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Button } from '../../components/ui/button.tsx'
import { t } from '../../i18n/index.ts'

import { simulatorCall } from './client.ts'

import type { MobileSimulatorErrorCode } from '../../../shared/mexerica/mobile-simulator.ts'

function useSimulatorScreenshot({
  teamId,
  deviceId,
  enabled,
  refreshKey,
  onError,
}: {
  teamId: string
  deviceId: string
  enabled: boolean
  refreshKey: number
  onError: (code: MobileSimulatorErrorCode) => void
}) {
  const [tick, setTick] = useState(0)
  const requestKey = `${teamId}|${deviceId}|${String(enabled)}|${String(tick)}|${String(refreshKey)}`
  const [result, setResult] = useState<{ key: string; url: string | null } | null>(null)
  const loading = enabled && result?.key !== requestKey
  const url = enabled && result?.key === requestKey ? result.url : null

  useEffect(() => {
    if (!enabled) return
    let current = true
    let objectUrl: string | null = null

    void simulatorCall('mobile-simulator:screenshot', teamId, { deviceId }).then((reply) => {
      if (!current) return
      if (!reply.ok) {
        setResult({ key: requestKey, url: null })
        onError(reply.error)

        return
      }
      objectUrl = URL.createObjectURL(new Blob([reply.value], { type: 'image/png' }))
      setResult({ key: requestKey, url: objectUrl })
    })

    return () => {
      current = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [teamId, deviceId, enabled, requestKey, onError])

  return { url, loading, refresh: () => setTick((value) => value + 1) }
}

/** One still screenshot of the running device; a polling hook can replace the single fetch. */
export function SimulatorPreview({
  teamId,
  deviceId,
  deviceName,
  enabled,
  refreshKey = 0,
  onError,
}: {
  teamId: string
  deviceId: string
  deviceName: string
  enabled: boolean
  refreshKey?: number
  onError: (code: MobileSimulatorErrorCode) => void
}) {
  const { url, loading, refresh } = useSimulatorScreenshot({
    teamId,
    deviceId,
    enabled,
    refreshKey,
    onError,
  })

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col items-center gap-2">
      <div className="flex w-full items-center justify-end">
        <Button type="button" variant="ghost" size="sm" disabled={loading} onClick={refresh}>
          <RotateCw className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden />
          {t('Refresh')}
        </Button>
      </div>
      <div className="flex min-h-0 w-full max-w-72 flex-1 items-start justify-center">
        {loading && !url && (
          <div aria-busy="true" className="h-48 w-28 animate-pulse rounded-xl bg-surface-muted" />
        )}
        {url && (
          <img
            src={url}
            alt={t('Screen of {device}', { device: deviceName })}
            className="max-h-full w-full rounded-2xl border border-line-control object-contain"
          />
        )}
      </div>
    </div>
  )
}
