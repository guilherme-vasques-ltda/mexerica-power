import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { inputClasses } from '../../views/settings/styles'

import { datetimeLocalValue, parseSnoozeLocalTime, snoozeUntilProblem } from './snooze'

/** Pick any future time, up to a year ahead, to snooze a conversation. */
export function SnoozeUntilDialog({
  onSnooze,
  onClose,
}: {
  onSnooze: (until: Date) => void
  onClose: () => void
}) {
  const [value, setValue] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const now = new Date()
  const max = new Date(now)

  max.setFullYear(max.getFullYear() + 1)

  const submit = () => {
    const until = parseSnoozeLocalTime(value)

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
          {t('Date and time')}
          <input
            type="datetime-local"
            value={value}
            min={datetimeLocalValue(new Date(now.getTime() + 60_000))}
            max={datetimeLocalValue(max)}
            onChange={(event) => {
              setValue(event.target.value)
              setProblem(null)
            }}
            className={`${inputClasses} mt-1`}
          />
        </label>
        {problem && (
          <p role="alert" className="text-[12.5px] text-error">
            {problem}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button type="submit" variant="primary" size="sm" disabled={!value}>
            {t('Snooze')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
