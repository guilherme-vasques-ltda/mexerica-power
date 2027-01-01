import clsx from 'clsx'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

import type { BlindCase } from './view'
import type { ComparisonChoice } from '../../../shared/mexerica/instruction-compare'

const CARD =
  'min-w-0 whitespace-pre-wrap break-words rounded-xl border-2 bg-surface-sunken px-3.5 py-3 text-[13px] leading-5 text-main'

const CHOICES: [ComparisonChoice, () => string][] = [
  ['a', () => t('A is better')],
  ['b', () => t('B is better')],
  ['tie', () => t('Either way')],
]

function AnswerCard({ label, text, selected }: { label: string; text: string; selected: boolean }) {
  return (
    <section className={clsx(CARD, selected ? 'border-action-primary' : 'border-transparent')}>
      <h3 className="mb-1.5 text-[12.5px] font-semibold text-secondary">{label}</h3>
      <p dir="auto">{text}</p>
    </section>
  )
}

export function BlindStep({
  cases,
  index,
  vote,
  saving,
  onVote,
  onBack,
  onNext,
  onClose,
}: {
  cases: BlindCase[]
  index: number
  vote: ComparisonChoice | undefined
  saving: boolean
  onVote: (choice: ComparisonChoice) => void
  onBack: () => void
  onNext: () => void
  onClose: () => void
}) {
  const each = cases[index]
  const total = cases.length
  const same = each?.same === true
  const last = index >= total - 1
  const answer = each?.answers?.a ?? each?.answers?.b ?? ''

  if (!each) return null

  return (
    <Modal
      open
      title={t('Case {n} of {total}: {title}', {
        n: index + 1,
        total,
        title: each.title,
      })}
      description={
        same
          ? undefined
          : t(
              'Which answer is better? At the end, the app shows which one came from the new instructions.',
            )
      }
      width={820}
      closeOnBackdrop={false}
      onClose={onClose}
      footer={
        <ModalFooter>
          {index > 0 && (
            <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={onBack}>
              {t('Back')}
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            disabled={saving || (!same && !vote)}
            focusableWhenDisabled={saving}
            onClick={onNext}
          >
            {last ? t('See the result') : t('Next case')}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody className="space-y-1">
        <p className="text-secondary">
          <span className="font-medium text-main">{t('What you asked:')}</span>{' '}
          <span dir="auto" className="whitespace-pre-wrap break-words">
            {each.prompt}
          </span>
        </p>
        {each.watch && (
          <p className="text-secondary">
            <span>{t('What to watch for:')}</span> <span dir="auto">{each.watch}</span>
          </p>
        )}
        {same ? (
          <div className={clsx(CARD, 'mt-3.5 border-transparent')}>
            <h3 className="mb-1.5 text-[12.5px] font-semibold text-secondary">
              {t('Nothing changed in this case. Both answers are the same:')}
            </h3>
            <p dir="auto">{answer}</p>
          </div>
        ) : (
          <>
            <div className="mt-3.5 mb-1.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <AnswerCard
                label={t('Answer A')}
                text={each.answers?.a ?? ''}
                selected={vote === 'a'}
              />
              <AnswerCard
                label={t('Answer B')}
                text={each.answers?.b ?? ''}
                selected={vote === 'b'}
              />
            </div>
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
              {CHOICES.map(([value, label]) => {
                const pressed = vote === value

                return (
                  <Button
                    key={value}
                    type="button"
                    size="sm"
                    variant="secondary"
                    aria-pressed={pressed}
                    className={clsx(
                      'justify-center',
                      pressed &&
                        'bg-state-selected shadow-[0_0_0_1px_rgb(var(--color-action-primary))] enabled:hover:bg-state-selected',
                    )}
                    onClick={() => onVote(value)}
                  >
                    {label()}
                  </Button>
                )
              })}
            </div>
          </>
        )}
      </ModalBody>
    </Modal>
  )
}
