import { AppSelect } from '../../../components/ui/select'
import { locale, t } from '../../../i18n'
import { timeZoneName } from '../../../lib/time-zone-name'
import { DateInput } from '../../personal-tasks/DateField'
import { dateText } from '../../personal-tasks/localDate'

import type { RuleExpiry } from '../../../../shared/mexerica/project-home'

export function RuleValidityText({ expiry }: { expiry: RuleExpiry }) {
  return (
    <span className="block text-xs text-secondary">
      {t('Through {date} · {zone}', {
        date: dateText(expiry.date, locale),
        zone: timeZoneName(expiry.timeZone, locale, new Date()),
      })}
    </span>
  )
}

export function RuleValidity({
  expiry,
  editable,
  onChange,
}: {
  expiry: RuleExpiry | null
  editable: boolean
  onChange: (expiry: RuleExpiry | null) => void
}) {
  return (
    <div className="space-y-2">
      <p className="font-medium">{t('Validity')}</p>
      <AppSelect
        value={expiry ? 'dated' : 'none'}
        ariaLabel={t('Validity')}
        options={[
          { value: 'none', label: t('No deadline') },
          { value: 'dated', label: t('Until a date') },
        ]}
        disabled={!editable}
        onValueChange={(value) =>
          onChange(
            value === 'dated'
              ? (expiry ?? { date: '', timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })
              : null,
          )
        }
      />
      {expiry && (
        <div className="max-w-64 space-y-1.5">
          <DateInput
            formField
            label={t('End date')}
            value={expiry.date}
            disabled={!editable}
            change={(date) => onChange({ ...expiry, date })}
          />
          <p className="project-home-note">
            {t('Through the end of the day in {zone}.', {
              zone: timeZoneName(expiry.timeZone, locale, new Date()),
            })}
          </p>
        </div>
      )}
    </div>
  )
}
