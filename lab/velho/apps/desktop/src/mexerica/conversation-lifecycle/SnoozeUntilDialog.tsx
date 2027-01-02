import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { inputClasses } from '../../views/settings/styles'
import { useClockPresentation } from '../clock-format/preference'

import {
  datetimeLocalValue,
  parseSnoozeLocalTime,
  SNOOZE_MINUTES,
  snoozeHourOptions,
  snoozeUntilProblem,
} from './snooze'

/** Pick any future time, up to a year ahead, to snooze a conversation. */
export function SnoozeUntilDialog({
  onSnooze,
  onClose,
}: {
  onSnooze: (until: Date) => void
  onClose: () => void
}) {
  const { format } = useClockPresentation()
  const [day, setDay] = useState('')
  const [hour, setHour] = useState('09')
  const [minute, setMinute] = useState('00')
  const [problem, setProblem] = useState<string | null>(null)
  const now = new Date()
  const max = new Date(now)

  max.setFullYear(max.getFullYear() + 1)

  const submit = () => {
    const until = parseSnoozeLocalTime(`${day}T${hour}:${minute}`)

    if (!until || snoozeUntilProblem(until, new Date())) {
      setProblem(t('Choose a date in the future, up to one year ahead.'))

      return
    }
    onSnooze(until)
  }

  return (
    <Modal open onClose={onClose} title={t('Snooze until')} width={420} layer="stepUp">
      <form
        className="space-y-4 p-5 text-sm"
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <label className="block text-[12.5px] text-secondary">
          {t('Date')}
          <input
            type="date"
            value={day}
            min={datetimeLocalValue(now).slice(0, 10)}
            max={datetimeLocalValue(max).slice(0, 10)}
            onChange={(event) => {
              setDay(event.target.value)
              setProblem(null)
            }}
            className={`${inputClasses} mt-1`}
          />
        </label>
        <fieldset className="text-[12.5px] text-secondary">
          <legend>{t('Time')}</legend>
          <div className="mt-1 grid grid-cols-2 gap-2">
            <AppSelect
              value={hour}
              options={snoozeHourOptions(format)}
              ariaLabel={t('Hour')}
              positionerClassName="!z-step-up"
              onValueChange={(next) => {
                setHour(next)
                setProblem(null)
              }}
            />
            <AppSelect
              value={minute}
              options={SNOOZE_MINUTES}
              ariaLabel={t('Minute')}
              positionerClassName="!z-step-up"
              onValueChange={(next) => {
                setMinute(next)
                setProblem(null)
              }}
            />
          </div>
        </fieldset>
        {problem && (
          <p role="alert" className="text-[12.5px] text-error">
            {problem}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button type="submit" variant="primary" size="sm" disabled={!day}>
            {t('Snooze')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
