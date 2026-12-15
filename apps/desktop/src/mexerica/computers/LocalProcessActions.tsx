import { useState } from 'react'

import { api } from '../../api'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import type { LocalProcess, LocalProcessAction } from '../../api/local-diagnostics-types'

export function LocalProcessActions({
  process,
  paused = false,
  onStopped,
}: {
  process: Pick<LocalProcess, 'processId' | 'canPause' | 'canTerminate'> & {
    source?: LocalProcess['source']
  }
  paused?: boolean
  onStopped?: () => void
}) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const { processId, canPause, canTerminate } = process

  if (!processId) return null

  async function act(action: LocalProcessAction) {
    if (!processId || pending) return
    setPending(true)
    setError('')
    try {
      const result = await api.localDiagnosticsAction({ processId, action })

      if (result.ok) {
        if (action === 'terminate') onStopped?.()
      } else if (result.reason !== 'cancelled') {
        setError(
          result.reason === 'not-found' || result.reason === 'stale-process'
            ? t('Process no longer available')
            : t('Could not control this process'),
        )
        if (action === 'terminate') onStopped?.()
      }
    } catch {
      setError(t('Could not control this process'))
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {paused && (
        <Button variant="secondary" size="sm" disabled={pending} onClick={() => void act('resume')}>
          {t('Resume')}
        </Button>
      )}
      {!paused && canPause && (
        <Button
          variant="secondary"
          size="sm"
          disabled={pending}
          onClick={() => void act('pause')}
          title={
            process.source === 'exec'
              ? t('The command timeout still runs while paused.')
              : undefined
          }
        >
          {t('Pause')}
        </Button>
      )}
      {canTerminate && (
        <Button variant="ghost" size="sm" disabled={pending} onClick={() => void act('terminate')}>
          {t('Stop process')}
        </Button>
      )}
      {error && (
        <span role="status" className="text-xs text-danger">
          {error}
        </span>
      )}
    </div>
  )
}
