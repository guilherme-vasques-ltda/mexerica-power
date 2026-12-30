import { useState } from 'react'

import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { Checkbox } from '../../../components/ui/checkbox'
import { fieldClass } from '../../../components/ui/input-group'
import { AppSelect } from '../../../components/ui/select'
import { t } from '../../../i18n'

import { outcomePeriod } from '../../../../shared/mexerica/page-outcomes'
import { pageExpired } from '../../../../shared/mexerica/pages'

import { ModalBody, ModalFooter } from '../../dialog/ModalLayout'
import { formatDate, updatedSeconds } from './time'

import type { StartOutcome as Input } from '../../../../shared/mexerica/page-outcomes'
import type { ListedPage } from '../../../../shared/mexerica/pages'

export function StartOutcome({
  target,
  pages,
  now,
  busy,
  close,
  save,
}: {
  target: ListedPage
  pages: ListedPage[]
  now: number
  busy: boolean
  close: () => void
  save: (input: Input) => void
}) {
  const [goal, setGoal] = useState('')
  const [measure, setMeasure] = useState('')
  const [direction, setDirection] = useState<Input['direction']>('higher')
  const [controls, setControls] = useState<string[]>([])
  const updated = updatedSeconds(target)
  const available = pages.filter(
    (page) =>
      page.id !== target.id &&
      page.visibility === 'link' &&
      !!page.origin &&
      page.origin.teamId === target.origin?.teamId &&
      !page.deleting &&
      !pageExpired(page, now) &&
      updatedSeconds(page) * 1000 <= outcomePeriod(updated, 28).start,
  )

  return (
    <Modal
      open
      title={t('Track page results')}
      description={target.title}
      width={560}
      onClose={busy ? undefined : close}
      footer={
        <ModalFooter>
          <Button variant="ghost" size="sm" disabled={busy} onClick={close}>
            {t('Cancel')}
          </Button>
          <Button
            size="sm"
            disabled={
              busy ||
              !goal.trim() ||
              !measure.trim() ||
              controls.filter((id) => available.some((page) => page.id === id)).length < 2
            }
            onClick={() =>
              save({
                pageId: target.id,
                version: target.version,
                updated,
                goal,
                measure,
                direction,
                controls,
              })
            }
          >
            {t('Save')}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody className="flex flex-col gap-3 text-[13px]">
        <p className="text-secondary">
          {t('Version')} {target.version} · {formatDate(updated * 1000)}
        </p>
        <label className="grid gap-1">
          {t('What should improve?')}
          <input
            className={`${fieldClass} h-9`}
            maxLength={240}
            value={goal}
            onChange={(event) => setGoal(event.target.value)}
          />
        </label>
        <label className="grid gap-1">
          {t('How will you measure it?')}
          <input
            className={`${fieldClass} h-9`}
            maxLength={240}
            value={measure}
            onChange={(event) => setMeasure(event.target.value)}
          />
        </label>
        <AppSelect
          ariaLabel={t('Direction')}
          value={direction}
          options={[
            { value: 'higher', label: t('More') },
            { value: 'lower', label: t('Less') },
          ]}
          onValueChange={(choice) => setDirection(choice === 'lower' ? 'lower' : 'higher')}
        />
        <fieldset className="grid gap-1">
          <legend className="mb-1 font-medium">{t('Choose 2 to 6 similar pages.')}</legend>
          {available.length < 2 && (
            <p className="text-secondary">{t('Insufficient comparable data')}</p>
          )}
          {available.map((page) => (
            <label key={page.id} className="flex items-center gap-2 py-1">
              <Checkbox
                checked={controls.includes(page.id)}
                disabled={busy || (controls.length >= 6 && !controls.includes(page.id))}
                onCheckedChange={(checked) =>
                  setControls((ids) =>
                    checked ? [...ids, page.id] : ids.filter((id) => id !== page.id),
                  )
                }
              />
              {page.title}
            </label>
          ))}
        </fieldset>
      </ModalBody>
    </Modal>
  )
}
