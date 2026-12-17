import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { repeatName } from './inputs'

import type { RepeatInput } from './contract'

export type Every = RepeatInput['every'] | 'none'

export function RepeatFields({
  every,
  date,
  until,
  change,
}: {
  every: Every
  date: string
  until?: string
  change: (value: Every) => void
}) {
  return (
    <div className="personal-task-fields">
      <div className="personal-task-field">
        <span>{t('Repeat')}</span>
        <AppSelect
          ariaLabel={t('Repeat')}
          value={every}
          disabled={!date}
          options={(['none', 'day', 'week', 'month'] as const).map((value) => ({
            value,
            label: repeatName(value === 'none' ? '' : value),
          }))}
          onValueChange={(value) => change(value as Every)}
        />
      </div>
      <label>
        {t('Ends on (optional)')}
        <input
          type="date"
          name="until"
          min={date || undefined}
          disabled={every === 'none' || !date}
          defaultValue={until}
        />
      </label>
    </div>
  )
}
