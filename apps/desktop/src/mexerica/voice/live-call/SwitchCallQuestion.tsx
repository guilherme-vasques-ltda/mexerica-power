import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { ModalBody, ModalFooter } from '../../dialog/ModalLayout'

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
        <ModalFooter>
          <Button variant="ghost" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button onClick={onSwitch}>{t('Call the Bot')}</Button>
        </ModalFooter>
      }
    >
      <ModalBody className="space-y-1">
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
      </ModalBody>
    </Modal>
  )
}
