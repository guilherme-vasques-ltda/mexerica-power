import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { openDriveDocument } from '../drive/open'

import { openPersonalDrive } from './furtherLeave.ts'

type Destination = '' | 'agent' | 'drive'

/** The one next step, or none until a destination is chosen. */
export function FurtherActions({
  teamId,
  destination,
  uncertain,
  conflict,
  savedId,
  busy,
  canLeave,
  ready,
  canRetry,
  onLeft,
  onDrive,
  onAgent,
}: {
  teamId: string
  destination: Destination
  uncertain: boolean
  conflict: boolean
  savedId: string | undefined
  busy: boolean
  canLeave: boolean
  ready: boolean
  canRetry: boolean
  onLeft?: () => void
  onDrive: (another?: boolean) => void
  onAgent: () => void
}) {
  const openThenLeave = (open: () => void) => {
    open()
    onLeft?.()
  }
  let action = null

  if (destination === 'drive' && uncertain)
    action = (
      <>
        {canRetry && (
          <Button type="button" disabled={busy} onClick={() => onDrive()}>
            {t('Try again')}
          </Button>
        )}
        <Button
          type="button"
          variant="secondary"
          onClick={() => openThenLeave(() => openPersonalDrive(teamId))}
        >
          {t('Open Drive')}
        </Button>
      </>
    )
  else if (destination === 'drive' && conflict)
    action = (
      <Button type="button" disabled={!canLeave || busy} onClick={() => onDrive(true)}>
        {t('Save another copy')}
      </Button>
    )
  else if (destination === 'drive' && savedId)
    action = (
      <Button
        type="button"
        variant="secondary"
        onClick={() => openThenLeave(() => openDriveDocument(teamId, savedId))}
      >
        {t('Open in Drive')}
      </Button>
    )
  else if (destination !== '') {
    let label = t('Save a copy')

    if (busy) label = t('Saving…')
    else if (destination === 'agent') label = t('Add to the draft')
    action = (
      <Button
        type="button"
        disabled={!ready}
        onClick={() => (destination === 'agent' ? onAgent() : onDrive())}
      >
        {label}
      </Button>
    )
  }

  return <div className="flex flex-wrap justify-end gap-2">{action}</div>
}
