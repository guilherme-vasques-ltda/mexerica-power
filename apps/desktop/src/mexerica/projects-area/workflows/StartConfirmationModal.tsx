import { useState } from 'react'

import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { fieldClass } from '../../../components/ui/input-group'
import { t } from '../../../i18n'
import { ModalBody, ModalFooter } from '../../dialog/ModalLayout'

import { isConfirmationReference } from './model'

export function StartConfirmationModal({
  starting,
  onStart,
  onClose,
}: {
  starting: boolean
  onStart: (request: string) => void
  onClose: () => void
}) {
  const [request, setRequest] = useState('')
  const reference = request.trim()
  const valid = isConfirmationReference(reference)
  const submit = () => {
    if (valid && !starting) onStart(reference)
  }

  return (
    <Modal
      open
      onClose={starting ? undefined : onClose}
      title={t('Start run')}
      width={480}
      closeOnBackdrop={false}
      footer={
        <ModalFooter>
          <Button type="button" variant="ghost" size="sm" disabled={starting} onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button type="button" size="sm" disabled={starting || !valid} onClick={submit}>
            {starting ? t('Starting…') : t('Start run')}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody className="text-[12.5px]">
        <label className="block space-y-1">
          <span className="block text-secondary">{t('Request reference')}</span>
          <input
            dir="ltr"
            className={`${fieldClass} h-9 w-full px-3`}
            maxLength={80}
            value={request}
            disabled={starting}
            aria-invalid={Boolean(reference) && !valid}
            onChange={(event) => setRequest(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') submit()
            }}
          />
        </label>
      </ModalBody>
    </Modal>
  )
}
