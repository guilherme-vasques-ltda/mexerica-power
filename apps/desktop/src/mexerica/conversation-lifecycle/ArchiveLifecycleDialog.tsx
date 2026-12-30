import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

/** Asked before archiving a conversation with visible work or active automations. */
export function ArchiveLifecycleDialog({
  count,
  workInProgress,
  onOpenWork,
  onDoneForNow,
  onArchive,
  onClose,
}: {
  count: number
  workInProgress: boolean
  onOpenWork: () => void
  onDoneForNow: () => void
  onArchive: () => void
  onClose: () => void
}) {
  const message =
    count === 1
      ? t('Archiving stops 1 active routine or Loop. Done for now keeps it running.')
      : t('Archiving stops {count} active routines or Loops. Done for now keeps them running.', {
          count,
        })

  return (
    <Modal
      open
      onClose={onClose}
      title={workInProgress ? t('Work in progress') : t('Active routines in this conversation')}
      width={480}
      layer="stepUp"
    >
      <div className="space-y-4 p-5 text-sm">
        {workInProgress && (
          <p className="text-secondary">
            {t('There is an open question or work in progress in this conversation.')}
          </p>
        )}
        {count > 0 && <p className="text-secondary">{message}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button type="button" variant="secondary" size="sm" onClick={onArchive}>
            {t('Archive anyway')}
          </Button>
          {count > 0 && (
            <Button
              type="button"
              variant={workInProgress ? 'secondary' : 'primary'}
              size="sm"
              onClick={onDoneForNow}
            >
              {t('Done for now')}
            </Button>
          )}
          {workInProgress && (
            <Button type="button" variant="primary" size="sm" onClick={onOpenWork}>
              {t('Open conversation')}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  )
}
