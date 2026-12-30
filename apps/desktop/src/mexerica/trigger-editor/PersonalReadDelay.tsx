// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useId } from 'react'

import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { personalDelayMinutes } from './personalReadContract'

import type { PersonalDelayMinutes } from './personalReadContract'

export function PersonalReadDelay({
  minutes,
  disabled,
  onChange,
}: {
  minutes: PersonalDelayMinutes | null
  disabled: boolean
  onChange: (minutes: PersonalDelayMinutes | null) => void
}) {
  const id = useId()

  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-secondary">
        {t('How late the private report can start')}
      </label>
      <AppSelect
        id={id}
        disabled={disabled}
        value={minutes === null ? 'none' : String(minutes)}
        options={[
          { value: 'none', label: t('No limit') },
          ...personalDelayMinutes.map((count) => ({
            value: String(count),
            label: t('{count} minutes', { count }),
          })),
        ]}
        onValueChange={(value) =>
          onChange(personalDelayMinutes.find((n) => String(n) === value) ?? null)
        }
      />
      <p className="text-xs leading-5 text-secondary">
        {t('Only the latest scheduled report can start after a delay.')}
      </p>
    </div>
  )
}
