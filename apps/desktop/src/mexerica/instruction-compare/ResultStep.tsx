import clsx from 'clsx'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

import { caseOutcome, comparisonTotals } from './view'

import type { Outcome } from './view'
import type { Comparison, ComparisonCase } from '../../../shared/mexerica/instruction-compare'

const CARD =
  'min-w-0 whitespace-pre-wrap break-words rounded-xl border-2 bg-surface-sunken px-3.5 py-3 text-[13px] leading-5 text-main'

const LABELS: Record<Outcome, () => string> = {
  same: () => t('Nothing changed'),
  tie: () => t('Either way'),
  new: () => t('Better: new'),
  old: () => t('Better: old'),
}

function Pair({ each, outcome }: { each: ComparisonCase; outcome: Outcome }) {
  const newSide = each.newSide ?? 'a'
  const oldSide = newSide === 'a' ? 'b' : 'a'
  const oldLetter = oldSide === 'a' ? 'A' : 'B'
  const newLetter = newSide === 'a' ? 'A' : 'B'
  const side = (letter: string, text: string, label: string, chosen: boolean) => (
    <section
      key={letter}
      className={clsx(CARD, chosen ? 'border-action-primary' : 'border-transparent')}
    >
      <h3 className="mb-1.5 text-[12.5px] font-semibold text-secondary">{label}</h3>
      <p dir="auto">{text}</p>
    </section>
  )

  return (
    <div className="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
      {side(
        oldLetter,
        each.answers?.[oldSide] ?? '',
        t('{label} (was {letter})', { label: t('Before'), letter: oldLetter }),
        outcome === 'old',
      )}
      {side(
        newLetter,
        each.answers?.[newSide] ?? '',
        t('{label} (was {letter})', { label: t('After'), letter: newLetter }),
        outcome === 'new',
      )}
    </div>
  )
}

export function ResultStep({
  comparison,
  restoring,
  onAdjust,
  onKeep,
  onRestore,
}: {
  comparison: Comparison
  restoring: boolean
  onAdjust: () => void
  onKeep: () => void
  onRestore: () => void
}) {
  const cases = comparison.cases
  const total = cases.length
  const totals = comparisonTotals(comparison)
  const none = totals.same === total
  const oldWins = totals.old > totals.new
  const title = none
    ? t('Nothing changed in the {n} cases', { n: total })
    : totals.new > totals.old
      ? t('You preferred the new instructions')
      : oldWins
        ? t('You preferred the old instructions')
        : totals.new > 0
          ? t('It was a tie')
          : t('Either way for you')
  const description = none
    ? t('The answers were the same with the old and the new instructions.')
    : t('New better in {new}, old better in {old}, no difference in {rest}.', {
        new: totals.new,
        old: totals.old,
        rest: Math.max(0, total - totals.new - totals.old),
      })

  return (
    <Modal
      open
      title={title}
      description={description}
      width={820}
      closeOnBackdrop={false}
      onClose={onKeep}
      footer={
        <ModalFooter>
          <div className="flex w-full flex-wrap items-center justify-end gap-2">
            <span className="me-auto min-w-0 text-[12px] text-tertiary">
              {t('The new instructions are already in effect.')}
            </span>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={restoring}
                onClick={onAdjust}
              >
                {t('Adjust')}
              </Button>
              {oldWins ? (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={restoring}
                    onClick={onKeep}
                  >
                    {t('Keep the new ones')}
                  </Button>
                  <Button type="button" size="sm" disabled={restoring} onClick={onRestore}>
                    {t('Back to the old ones')}
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={restoring}
                    onClick={onRestore}
                  >
                    {t('Back to the old ones')}
                  </Button>
                  <Button type="button" size="sm" disabled={restoring} onClick={onKeep}>
                    {t('Keep the new ones')}
                  </Button>
                </>
              )}
            </div>
          </div>
        </ModalFooter>
      }
    >
      <ModalBody>
        {cases.map((each) => {
          const outcome = caseOutcome(each)
          const same = outcome === 'same'

          return (
            <details
              key={each.id}
              className="border-t border-line-control py-2.5 first:border-t-0"
              open={outcome === 'old'}
            >
              <summary className="flex cursor-pointer justify-between gap-3">
                <b dir="auto" className="font-medium text-main">
                  {each.title}
                </b>
                <span className="shrink-0 text-end text-secondary">{LABELS[outcome]()}</span>
              </summary>
              {same ? (
                <div className={clsx(CARD, 'mt-2.5 border-transparent')}>
                  <p dir="auto">{each.answers?.a ?? each.answers?.b ?? ''}</p>
                </div>
              ) : (
                <Pair each={each} outcome={outcome} />
              )}
            </details>
          )
        })}
        <p className="mt-3 text-[12px] text-tertiary">
          {t('The AI writes a little differently each time. A few cases give a hint, not proof.')}
        </p>
      </ModalBody>
    </Modal>
  )
}
