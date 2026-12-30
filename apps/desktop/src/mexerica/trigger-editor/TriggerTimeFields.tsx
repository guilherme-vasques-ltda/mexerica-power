import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { useClockPresentation } from '../clock-format/preference'
import { snoozeHourOptions, SNOOZE_MINUTES } from '../conversation-lifecycle/snooze'

export function TriggerTimeFields({
  value,
  hourId,
  onChange,
}: {
  value: string
  hourId?: string
  onChange: (value: string) => void
}) {
  const { format } = useClockPresentation()
  const [hour, minute] = value.split(':')

  return (
    <fieldset className="space-y-1">
      <legend className="text-secondary">{t('Time')}</legend>
      <div className="grid grid-cols-2 gap-2">
        <AppSelect
          id={hourId}
          value={hour}
          ariaLabel={t('Hour')}
          options={snoozeHourOptions(format)}
          onValueChange={(next) => onChange(`${next}:${minute}`)}
        />
        <AppSelect
          value={minute}
          ariaLabel={t('Minute')}
          options={SNOOZE_MINUTES}
          onValueChange={(next) => onChange(`${hour}:${next}`)}
        />
      </div>
    </fieldset>
  )
}
