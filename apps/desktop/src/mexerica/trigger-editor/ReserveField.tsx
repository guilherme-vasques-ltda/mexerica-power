import { AppSelect } from '../../components/ui/select'
import { locale, t } from '../../i18n'
import { clockLabel } from '../clock-format/preference'
import type { AgentTrigger } from '../../api/agent-trigger-types'

type Choice = NonNullable<AgentTrigger['reserve']> | null

export function ReserveField({
  value,
  disabled,
  until,
  outcome,
  onChange,
}: {
  value: Choice
  disabled: boolean
  until?: string
  outcome?: AgentTrigger['reserveOutcome']
  onChange: (v: Choice) => void
}) {
  const label = t('Flexible read: balance to keep and maximum wait')
  const hours = new Intl.NumberFormat(locale, { style: 'unit', unit: 'hour', unitDisplay: 'short' })
  const percent = new Intl.NumberFormat(locale, { style: 'percent' })
  const options = [
    { value: 'off', label: t('Off') },
    ...[5, 10, 20].flatMap((p) =>
      [1, 3, 6].map((h) => ({
        value: `${p}-${h}`,
        label: `${percent.format(p / 100)} · ${hours.format(h)}`,
      })),
    ),
  ]

  return (
    <div className="space-y-1 text-secondary">
      <p>{label}</p>
      <AppSelect
        ariaLabel={label}
        disabled={disabled}
        value={value ? `${value.percent}-${value.hours}` : 'off'}
        options={options}
        onValueChange={(id) => {
          const [p, h] = id.split('-').map(Number)

          onChange(id === 'off' ? null : { percent: p, hours: h })
        }}
      />
      {outcome && !until && (
        <p role="status">
          {t('Last run')} ·{' '}
          {clockLabel(new Date(outcome.slot), { dateStyle: 'medium', timeStyle: 'short' })} ·{' '}
          {outcome.status === 'cancelled' ? t('Cancelled') : t('Failed')}
        </p>
      )}
      {until && (
        <p role="status">
          {t('Waiting for balance until {time}. Turn off and save to cancel.', {
            time: clockLabel(new Date(until), { dateStyle: 'medium', timeStyle: 'short' }),
          })}
        </p>
      )}
    </div>
  )
}
