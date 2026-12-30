import { fieldClass } from '../../../components/ui/input-group'
import { t } from '../../../i18n'

import { WORKFLOW_LIMITS } from './model'

export type ConfirmationFieldsValue = { triggerId: string; event: string; timeout: string }

export function ConfirmationFields({
  value,
  defaultTimeout,
  disabled,
  onChange,
}: {
  value: ConfirmationFieldsValue
  defaultTimeout: number
  disabled: boolean
  onChange: (value: ConfirmationFieldsValue) => void
}) {
  return (
    <div className="space-y-3">
      <label className="block space-y-1">
        <span className="block text-secondary">{t('Signed webhook reference')}</span>
        <input
          dir="ltr"
          className={`${fieldClass} h-9 w-full px-3`}
          maxLength={24}
          value={value.triggerId}
          disabled={disabled}
          onChange={(event) => onChange({ ...value, triggerId: event.target.value })}
        />
      </label>
      <label className="block space-y-1">
        <span className="block text-secondary">{t('Event')}</span>
        <input
          dir="ltr"
          className={`${fieldClass} h-9 w-full px-3`}
          maxLength={80}
          value={value.event}
          disabled={disabled}
          onChange={(event) => onChange({ ...value, event: event.target.value })}
        />
      </label>
      <label className="block space-y-1">
        <span className="block text-secondary">{t('Confirmation timeout (minutes)')}</span>
        <input
          type="number"
          min={1}
          max={WORKFLOW_LIMITS.timeoutMinutes}
          step={1}
          inputMode="numeric"
          className={`${fieldClass} h-9 w-28`}
          placeholder={String(defaultTimeout)}
          value={value.timeout}
          disabled={disabled}
          onChange={(event) => onChange({ ...value, timeout: event.target.value })}
        />
      </label>
    </div>
  )
}
