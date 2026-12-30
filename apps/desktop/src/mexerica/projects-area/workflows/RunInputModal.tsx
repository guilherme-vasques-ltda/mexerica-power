import { useState } from 'react'

import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { fieldClass } from '../../../components/ui/input-group'
import { t } from '../../../i18n'
import { ModalBody, ModalFooter } from '../../dialog/ModalLayout'

import { SALES_CORRECTION_INPUT_LIMIT, WORKFLOW_LIMITS } from './model'
import { SalesCorrectionRule } from './SalesCorrectionRule'

export function RunInputModal({
  name,
  starting,
  salesCorrection = false,
  onStart,
  onClose,
}: {
  name: string
  starting: boolean
  salesCorrection?: boolean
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
          <Button
            size="sm"
            disabled={
              starting ||
              (salesCorrection && (!input.trim() || input.length > SALES_CORRECTION_INPUT_LIMIT))
            }
            onClick={() => onStart(salesCorrection ? input : input.trim())}
          >
            {starting ? t('Starting…') : t('Start run')}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody className="space-y-2">
        {salesCorrection && <SalesCorrectionRule />}
        <label>
          {t('Input')}
          {!salesCorrection && <> · {t('Optional')}</>}
          <textarea
            className={`${fieldClass} min-h-24 w-full p-2`}
            value={input}
            maxLength={salesCorrection ? SALES_CORRECTION_INPUT_LIMIT : WORKFLOW_LIMITS.input}
            required={salesCorrection}
            disabled={starting}
            onChange={(event) => setInput(event.target.value)}
          />
        </label>
      </ModalBody>
    </Modal>
  )
}
