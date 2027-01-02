// The two answers to each request, side by side. While they are being marked nothing says which one
// had the skill; afterwards the same dialog shows it.
import clsx from 'clsx'
import { Check, X } from 'lucide-react'
import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

import type { SkillTrial, TrialSide } from '../../../shared/mexerica/skill-trial.ts'

const SIDES = ['a', 'b'] as const
const MARKS = [
  { right: true, Icon: Check, ink: 'text-status-success', label: () => t('Right|answer') },
  { right: false, Icon: X, ink: 'text-status-danger', label: () => t('Wrong|answer') },
]
const unmarked = ({ cases }: SkillTrial) =>
  cases.findIndex(({ right }) => SIDES.some((side) => right?.[side] === undefined))

export function AnswersDialog({
  trial,
  pending,
  onMark,
  onClose,
}: {
  trial: SkillTrial
  pending: boolean
  onMark: (index: number, side: TrialSide, right: boolean) => void
  onClose: () => void
}) {
  const [index, setIndex] = useState(() => Math.max(0, unmarked(trial)))
  const each = trial.cases[index]
  const finished = trial.status === 'finished'

  if (!each) return null
  const last = index === trial.cases.length - 1
  const marked = SIDES.every((side) => each.right?.[side] !== undefined)
  const name = (side: TrialSide) => {
    if (!each.withSide) return side === 'a' ? t('Answer A') : t('Answer B')

    return side === each.withSide ? t('With the skill') : t('Without the skill')
  }

  return (
    <Modal
      open
      title={t('Request {n} of {total}', {
        n: String(index + 1),
        total: String(trial.cases.length),
      })}
      description={
        finished ? undefined : t('Mark each answer. At the end, we show which one used the skill.')
      }
      width={820}
      closeOnBackdrop={false}
      onClose={onClose}
      footer={
        <ModalFooter>
          {index > 0 && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={() => setIndex(index - 1)}
            >
              {t('Back')}
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            disabled={pending || !marked}
            focusableWhenDisabled={pending}
            onClick={() => {
              if (last) onClose()
              else setIndex(index + 1)
            }}
          >
            {last ? t('See the result') : t('Next')}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody>
        <p className="text-secondary">
          <span className="font-medium text-main">{t('What you asked:')}</span>{' '}
          <span dir="auto" className="whitespace-pre-wrap break-words">
            {each.prompt}
          </span>
        </p>
        <div className="mb-1.5 mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {SIDES.map((side) => (
            <section
              key={side}
              aria-label={name(side)}
              className="flex min-w-0 flex-col rounded-xl bg-surface-sunken px-3.5 py-3"
            >
              <h3 className="mb-1.5 text-[12.5px] font-semibold text-secondary">{name(side)}</h3>
              <p
                dir="auto"
                className="max-h-72 flex-1 overflow-y-auto whitespace-pre-wrap break-words text-[13px] leading-5 text-main"
              >
                {each.answers?.[side]}
              </p>
              <div className="mt-3 flex gap-2">
                {MARKS.map(({ right, Icon, ink, label }) => {
                  const pressed = each.right?.[side] === right

                  if (finished && !pressed) return null

                  return (
                    <Button
                      key={String(right)}
                      type="button"
                      size="sm"
                      variant="secondary"
                      aria-pressed={pressed}
                      disabled={finished || pending}
                      focusableWhenDisabled={pending}
                      className={clsx(
                        pressed &&
                          'bg-state-selected shadow-[0_0_0_1px_rgb(var(--color-action-primary))] enabled:hover:bg-state-selected',
                      )}
                      onClick={() => onMark(index, side, right)}
                    >
                      <Icon className={clsx('h-3.5 w-3.5', ink)} strokeWidth={2.2} />
                      {label()}
                    </Button>
                  )
                })}
              </div>
            </section>
          ))}
        </div>
      </ModalBody>
    </Modal>
  )
}
