import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

import { compareFailureText } from './texts'

import type { Comparison } from '../../../shared/mexerica/instruction-compare'

function stateOf(index: number, done: number, stopped: boolean): string {
  if (done >= (index + 1) * 2) return t('Ready')
  if (done > index * 2) return stopped ? t('Incomplete') : t('Responding…')

  return stopped ? t('Not started') : t('In queue')
}

export function RunStep({
  name,
  comparison,
  stopping,
  resuming,
  onStop,
  onResume,
  onLeave,
}: {
  name: string
  comparison: Comparison
  stopping: boolean
  resuming: boolean
  onStop: () => void
  onResume: () => void
  onLeave: () => void
}) {
  const stopped = comparison.status === 'stopped'
  const { done } = comparison.progress
  const total = comparison.progress.total || comparison.cases.length * 2
  const left = Math.max(0, total - done)
  const percent = total > 0 ? Math.min(100, (done / total) * 100) : 0
  const reason = stopped
    ? comparison.failure
      ? compareFailureText(comparison.failure)
      : t('It stopped before finishing.')
    : t('{name} is answering the cases with both versions of the instructions.', { name })

  return (
    <Modal
      open
      title={stopped ? t('The comparison stopped') : t('Preparing the answers')}
      description={reason}
      width={820}
      closeOnBackdrop={false}
      onClose={onLeave}
      footer={
        stopped ? (
          <ModalFooter status={t('{n} calls left', { n: left })}>
            <Button type="button" size="sm" variant="ghost" onClick={onLeave}>
              {t('Leave')}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={resuming}
              focusableWhenDisabled={resuming}
              onClick={onResume}
            >
              {t('Continue')}
            </Button>
          </ModalFooter>
        ) : (
          <ModalFooter>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={stopping}
              focusableWhenDisabled={stopping}
              onClick={onStop}
            >
              {t('Stop')}
            </Button>
          </ModalFooter>
        )
      }
    >
      <ModalBody className="space-y-2">
        <p className="text-secondary">{t('{done} of {total} answers ready', { done, total })}</p>
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={done}
          aria-label={t('{done} of {total} answers ready', { done, total })}
          className="h-1.5 overflow-hidden rounded-full bg-surface-sunken"
        >
          <div
            className="h-full bg-action-primary transition-[width] duration-250 motion-reduce:transition-none"
            style={{ width: `${String(percent)}%` }}
          />
        </div>
        <ul className="space-y-1 pt-1">
          {comparison.cases.map((each, index) => (
            <li key={each.id} className="flex items-baseline justify-between gap-3 py-1.5">
              <span dir="auto" className="min-w-0 font-medium text-main">
                {each.title}
              </span>
              <span className="shrink-0 text-secondary">{stateOf(index, done, stopped)}</span>
            </li>
          ))}
        </ul>
        {stopped && (
          <p className="pt-2 text-[12px] text-tertiary">
            {t('Continue where it stopped. The ready answers will not be asked again.')}
          </p>
        )}
      </ModalBody>
    </Modal>
  )
}
