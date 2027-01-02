import { useState } from 'react'

import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { fieldClass } from '../../../components/ui/input-group'
import { t } from '../../../i18n'
import { ModalBody, ModalFooter } from '../../dialog/ModalLayout'

import { WORKFLOW_LIMITS } from './model'

export function RunInputModal({
  name,
  starting,
  onStart,
  onClose,
}: {
  name: string
  starting: boolean
  onStart: (input: string) => void
  onClose: () => void
}) {
  const [input, setInput] = useState('')

  return (
    <Modal
      open
      title={t('Start run')}
      description={name}
      width={480}
      onClose={starting ? undefined : onClose}
      footer={
        <ModalFooter>
          <Button size="sm" variant="ghost" disabled={starting} onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button size="sm" disabled={starting} onClick={() => onStart(input.trim())}>
            {starting ? t('Starting…') : t('Start run')}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody>
        <label>
          {t('Input')} · {t('Optional')}
          <textarea
            className={`${fieldClass} min-h-24 w-full p-2`}
            value={input}
            maxLength={WORKFLOW_LIMITS.input}
            disabled={starting}
            onChange={(event) => setInput(event.target.value)}
          />
        </label>
      </ModalBody>
    </Modal>
  )
}
