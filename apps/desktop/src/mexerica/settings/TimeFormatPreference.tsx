import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import {
  CLOCK_FORMATS,
  clockExample,
  isClockFormat,
  setClockFormat,
  useClockPresentation,
} from '../clock-format/preference'

import type { ClockFormat } from '../clock-format/preference'

const NAMES: Record<ClockFormat, string> = {
  system: t('System'),
  '12h': t('12-hour'),
  '24h': t('24-hour'),
}

/** Appearance group: show times with the computer's clock, 12-hour or 24-hour. The time zone never changes. */
export function TimeFormatPreference() {
  const { format } = useClockPresentation()
  const options = CLOCK_FORMATS.map((value) => ({
    value,
    label: t('{name} ({example})', { name: NAMES[value], example: clockExample(value) }),
  }))

  return (
    <fieldset className="mt-8">
      <legend className="mb-1.5 text-[12.5px] font-medium text-secondary">
        {t('Time format')}
      </legend>
      <AppSelect
        value={format}
        options={options}
        ariaLabel={t('Time format')}
        onValueChange={(next) => {
          if (!isClockFormat(next) || next === format) return
          setClockFormat(next).catch(() => toast.error(t('Could not change the time format.')))
        }}
      />
      <span className="mt-1.5 block text-[12px] text-tertiary">
        {t('Changes only how times look. Your time zone and scheduled times stay the same.')}
      </span>
    </fieldset>
  )
}
