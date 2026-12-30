import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

export function ConfirmChange({
  label,
  name,
  note,
  pending,
  onClose,
  onConfirm,
}: {
  label: string
  name: string
  note: string
  pending: boolean
  onClose: () => void
  onConfirm: () => void
}) {
  return (
    <Modal
      open
      title={label}
      description={<bdi>{name}</bdi>}
      onClose={pending ? undefined : onClose}
      footer={
        <ModalFooter>
          <Button size="sm" variant="ghost" disabled={pending} onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button size="sm" variant="destructive" disabled={pending} onClick={onConfirm}>
            {pending ? t('Working...') : label}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody>
        <p className="m-0 text-[13px] text-secondary">{note}</p>
      </ModalBody>
    </Modal>
  )
}
