import { t } from '../../i18n'
import { DateInput } from '../personal-tasks/DateField'

import { TriggerTimeFields } from './TriggerTimeFields'

export function TriggerExpiryFields({
  id,
  value,
  onChange,
  invalid,
}: {
  id: string
  value: string
  onChange: (value: string) => void
  invalid: boolean
}) {
  const [day, time = '00:00'] = value.split('T')

  return (
    <fieldset className="space-y-1">
      <legend className="mb-1 text-secondary">
        {t('Expiry date')} · {t('Optional')}
      </legend>
      <DateInput
        id={id}
        label={t('Expiry date')}
        formField
        value={day}
        invalid={invalid}
        change={(next) => onChange(next ? `${next}T${time}` : '')}
      />
      {day && <TriggerTimeFields value={time} onChange={(next) => onChange(`${day}T${next}`)} />}
    </fieldset>
  )
}
