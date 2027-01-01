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
  onDrive: (another?: boolean) => void
  onAgent: () => void
}) {
  return (
    <div className="flex flex-wrap justify-end gap-2">
      {destination === 'drive' && uncertain ? (
        <Button type="button" variant="secondary" onClick={() => openPersonalDrive(teamId)}>
          {t('Open Drive')}
        </Button>
      ) : destination === 'drive' && conflict ? (
        <Button type="button" disabled={!canLeave || busy} onClick={() => onDrive(true)}>
          {t('Save another copy')}
        </Button>
      ) : destination === 'drive' && savedId ? (
        <Button
          type="button"
          variant="secondary"
          onClick={() => openDriveDocument(teamId, savedId)}
        >
          {t('Open in Drive')}
        </Button>
      ) : destination !== '' ? (
        <Button
          type="button"
          disabled={!ready}
          onClick={() => (destination === 'agent' ? onAgent() : onDrive())}
        >
          {busy
            ? t('Saving…')
            : destination === 'agent'
              ? t('Add to the draft')
              : t('Save a copy')}
        </Button>
      ) : null}
    </div>
  )
}
