import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

import { trialFailureText } from './texts'

import type { SkillTrial } from '../../../shared/mexerica/skill-trial.ts'

/** The answers on their way. Closing it leaves the test running. */
export function RunDialog({
  trial: { ai, status, failure, done, total },
  pending,
  onStop,
  onResume,
  onClose,
}: {
  trial: SkillTrial
  pending: boolean
  onStop: () => void
  onResume: () => void
  onClose: () => void
}) {
  const stopped = status === 'stopped'
  const progress = t('{done} of {total} answers ready', {
    done: String(done),
    total: String(total),
  })

  return (
    <Modal
      open
      title={stopped ? t('The test stopped') : t('Preparing the answers')}
      description={
        stopped
          ? trialFailureText(failure)
          : t('{name} is answering. You can close this and come back later.', { name: ai })
      }
      width={480}
      closeOnBackdrop={false}
      onClose={onClose}
      footer={
        <ModalFooter>
          {stopped && (
            <Button type="button" size="sm" variant="ghost" onClick={onClose}>
              {t('Leave')}
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant={stopped ? 'primary' : 'secondary'}
            disabled={pending}
            focusableWhenDisabled={pending}
            onClick={stopped ? onResume : onStop}
          >
            {stopped ? t('Continue') : t('Stop')}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody className="space-y-2">
        <p className="text-secondary" aria-live="polite">
          {progress}
        </p>
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={done}
          aria-label={progress}
          className="h-1.5 overflow-hidden rounded-full bg-surface-sunken"
        >
          <div
            className="h-full bg-line-brand transition-[width] duration-250 motion-reduce:transition-none"
            style={{ width: `${String((done / Math.max(1, total)) * 100)}%` }}
          />
        </div>
        {stopped && (
          <p className="text-[12px] text-tertiary">
            {t('Continue where it stopped. The ready answers will not be asked again.')}
          </p>
        )}
      </ModalBody>
    </Modal>
  )
}
