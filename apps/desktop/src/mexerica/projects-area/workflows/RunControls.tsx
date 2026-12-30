import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'

import type { WorkflowRunStatus } from './model'

export function RunControls({
  status,
  unavailable,
  canPause,
  skipVersion,
  busy,
  onPause,
  onResume,
  onSkip,
  onCancel,
}: {
  status: WorkflowRunStatus
  unavailable: boolean
  canPause: boolean
  skipVersion?: number
  busy: boolean
  onPause: () => void
  onResume: () => void
  onSkip: (version: number) => void
  onCancel: () => void
}) {
  const paused = status === 'paused'

  return (
    <div className="ms-auto flex items-center gap-1">
      {!unavailable && paused && (
        <Button size="xs" variant="ghost" disabled={busy} onClick={onResume}>
          {t('Resume|workflow')}
        </Button>
      )}
      {!unavailable && !paused && canPause && (
        <Button size="xs" variant="ghost" disabled={busy} onClick={onPause}>
          {t('Pause')}
        </Button>
      )}
      {!unavailable && paused && skipVersion !== undefined && (
        <Button size="xs" variant="secondary" disabled={busy} onClick={() => onSkip(skipVersion)}>
          {t('Skip this step')}
        </Button>
      )}
      <Button size="xs" variant="ghost" disabled={busy} onClick={onCancel}>
        {t('Cancel')}
      </Button>
    </div>
  )
}
