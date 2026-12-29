import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'

export function SwitchCallQuestion({
  from,
  to,
  onClose,
  onSwitch,
}: {
  from?: string
  to?: string
  onClose: () => void
  onSwitch: () => void
}) {
  return (
    <Modal
      open
      title={t('Switch the call?')}
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button onClick={onSwitch}>{t('Call the Bot')}</Button>
        </div>
      }
    >
      <div className="space-y-1 text-sm">
        {from && (
          <p>
            {t('From')} · {from}
          </p>
        )}
        {to && (
          <p>
            {t('To')} · {to}
          </p>
        )}
      </div>
    </Modal>
  )
}
