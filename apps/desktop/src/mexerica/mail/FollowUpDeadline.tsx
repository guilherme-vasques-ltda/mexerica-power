import { CalendarClock } from 'lucide-react'

import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

export function FollowUpDeadline({
  date,
  valid,
  setDate,
  ambiguity,
  setAmbiguity,
  timeZone,
  zones,
  setTimeZone,
  instants,
}: {
  date: string
  valid: boolean
  setDate: (date: string) => void
  ambiguity: string
  setAmbiguity: (value: string) => void
  timeZone: string
  zones: string[]
  setTimeZone: (zone: string) => void
  instants: string[]
}) {
  return (
    <>
      <label className="block space-y-1">
        <span className="flex items-center gap-1.5 font-semibold text-primary">
          <CalendarClock aria-hidden className="size-4 shrink-0 text-link" />
          {t('Deadline')}
        </span>
        <input
          className={`${fieldClass} h-9`}
          type="datetime-local"
          value={date}
          aria-invalid={Boolean(date) && !valid}
          onChange={(e) => {
            setDate(e.target.value)
            setAmbiguity('')
          }}
        />
      </label>
      <AppSelect
        ariaLabel={t('Time zone')}
        value={timeZone}
        onValueChange={(zone) => {
          setTimeZone(zone)
          setAmbiguity('')
        }}
        options={zones.map((zone) => ({ value: zone, label: <bdi>{zone}</bdi> }))}
      />
      {Boolean(date) && !instants.length && <p>{t('Choose a valid local time.')}</p>}
      {instants.length > 1 && (
        <AppSelect
          ariaLabel={t('Choose the exact time')}
          value={ambiguity}
          onValueChange={setAmbiguity}
          options={instants.map((instant) => ({ value: instant, label: <bdi>{instant}</bdi> }))}
        />
      )}
    </>
  )
}
