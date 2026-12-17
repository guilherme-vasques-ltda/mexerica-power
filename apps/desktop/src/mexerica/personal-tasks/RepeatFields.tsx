import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { DateInput } from './DateField'
import { repeatName } from './inputs'

import type { RepeatInput } from './contract'

export type Every = RepeatInput['every'] | 'none'

export function RepeatFields({
  every,
  date,
  until,
  change,
  changeUntil,
}: {
  every: Every
  date: string
  until: string
  change: (value: Every) => void
  changeUntil: (value: string) => void
}) {
  return (
    <>
      <AppSelect
        ariaLabel={t('Repeat')}
        size="sm"
        triggerClassName="personal-task-select"
        value={every}
        options={(['none', 'day', 'week', 'month'] as const).map((value) => ({
          value,
          label: repeatName(value === 'none' ? '' : value),
        }))}
        onValueChange={(value) => change(value as Every)}
      />
      {every !== 'none' && (
        <span className="personal-task-until">
          <small>{t('Ends on (optional)')}</small>
          <DateInput
            label={t('Ends on (optional)')}
            value={until}
            min={date}
            change={changeUntil}
          />
        </span>
      )}
    </>
  )
}
