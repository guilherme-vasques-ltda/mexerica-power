import { useId } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { t } from '../../i18n'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

import { MAX_COMPARE_CASES, MIN_COMPARE_CASES } from '../../../shared/mexerica/instruction-compare'

import type { ComparisonOffer } from '../../../shared/mexerica/instruction-compare'

export function PickStep({
  name,
  offer,
  picked,
  starting,
  onToggle,
  onCancel,
  onStart,
}: {
  name: string
  offer: ComparisonOffer
  picked: ReadonlySet<string>
  starting: boolean
  onToggle: (id: string) => void
  onCancel: () => void
  onStart: () => void
}) {
  const id = useId()
  const cases = offer.cases.slice(0, MAX_COMPARE_CASES)
  const count = cases.filter(({ id }) => picked.has(id)).length
  const enough = count >= MIN_COMPARE_CASES
  const calls = enough ? t('{n} calls|compare', { n: count * 2 }) : t('6 to 10 calls')
  const status = enough
    ? t('{count} cases · {calls} calls', { count, calls: count * 2 })
    : t('Choose at least 3 cases')

  return (
    <Modal
      open
      title={t('Compare before and after')}
      description={t('Choose 3 to 5 cases approved in Interview.')}
      width={480}
      closeOnBackdrop={false}
      onClose={onCancel}
      footer={
        <ModalFooter status={status}>
          <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
            {t('Cancel')}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!enough || starting}
            focusableWhenDisabled={starting}
            onClick={onStart}
          >
            {t('Compare')}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody className="space-y-2">
        <div className="rounded-lg bg-surface-sunken px-3.5 py-2.5">
          <p>
            <strong className="font-semibold text-main">{t('This uses your AI.')}</strong>{' '}
            <span className="text-secondary">
              {t(
                'It will make {calls} on the AI account you connected to {name}: two per case. Here it uses no tools or connectors. It sends, reads and changes nothing.',
                { calls, name },
              )}
            </span>
          </p>
        </div>
        <ul className="space-y-1">
          {cases.map((each) => {
            const box = `${id}-${each.id}`

            return (
              <li key={each.id}>
                <div className="flex items-start gap-2.5 rounded-lg px-1 py-2 hover:bg-state-hover">
                  <Checkbox
                    id={box}
                    aria-label={each.title}
                    checked={picked.has(each.id)}
                    onCheckedChange={() => onToggle(each.id)}
                    className="mt-0.5"
                  />
                  <label htmlFor={box} className="min-w-0 cursor-pointer">
                    <span dir="auto" className="block text-[13px] font-medium text-main">
                      {each.title}
                    </span>
                    <span dir="auto" className="block text-[12.5px] text-secondary">
                      {each.prompt}
                    </span>
                  </label>
                </div>
              </li>
            )
          })}
        </ul>
      </ModalBody>
    </Modal>
  )
}
