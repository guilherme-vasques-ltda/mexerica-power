import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

/** Asked before archiving a conversation that still runs Loops or routines. */
export function ArchiveLifecycleDialog({
  count,
  onDoneForNow,
  onArchive,
  onClose,
}: {
  count: number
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
      title={t('Active routines in this conversation')}
      width={480}
      layer="stepUp"
    >
      <div className="space-y-4 p-5 text-sm">
        <p className="text-secondary">{message}</p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button type="button" variant="secondary" size="sm" onClick={onArchive}>
            {t('Archive anyway')}
          </Button>
          <Button type="button" variant="primary" size="sm" onClick={onDoneForNow}>
            {t('Done for now')}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
