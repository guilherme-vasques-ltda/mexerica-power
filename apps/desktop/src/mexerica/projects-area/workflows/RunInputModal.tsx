import { useState } from 'react'

import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { fieldClass } from '../../../components/ui/input-group'
import { t } from '../../../i18n'
import { ModalBody, ModalFooter } from '../../dialog/ModalLayout'

import { WORKFLOW_LIMITS } from './model'

import type { Workflow, WorkflowRun } from './model'

export function RunInputModal({
  workflow,
  history,
  starting,
  onStart,
  onClose,
}: {
  workflow: Pick<Workflow, 'id' | 'name' | 'projectId'>
  history: readonly WorkflowRun[]
  starting: boolean
  onStart: (input: string) => void
  onClose: () => void
}) {
  const [input, setInput] = useState('')
  // The project list already projects each run for this viewer, newest first.
  const previousInput = history.find(
    (run) =>
      run.workflowId === workflow.id &&
      run.projectId === workflow.projectId &&
      run.input &&
      run.input.length <= WORKFLOW_LIMITS.input &&
      run.input.trim() !== '',
  )?.input

  return (
    <Modal
      open
      title={t('Start run')}
      description={workflow.name}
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
        {previousInput && input === '' && (
          <Button
            size="sm"
            variant="ghost"
            disabled={starting}
            onClick={() => setInput(previousInput)}
          >
            {t('Reuse instructions')}
          </Button>
        )}
      </ModalBody>
    </Modal>
  )
}
