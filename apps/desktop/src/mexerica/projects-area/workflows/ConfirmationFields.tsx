import { useId } from 'react'

import { fieldClass } from '../../../components/ui/input-group'
import { t } from '../../../i18n'

import { CONFIRMATION_INSTRUCTION_LIMIT, WORKFLOW_LIMITS } from './model'

import type { ConfirmationFieldsValue } from './confirmation-settings'

export function ConfirmationFields({
  value,
  defaultTimeout,
  follow,
  disabled,
  onChange,
}: {
  value: ConfirmationFieldsValue
  defaultTimeout: number
  /** The server shows the instruction in the creator's chat (MEP-2636). */
  follow?: boolean
  disabled: boolean
  onChange: (value: ConfirmationFieldsValue) => void
}) {
  const hintId = useId()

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
      {follow && (
        <div className="space-y-1">
          <label className="block space-y-1">
            <span className="block text-secondary">{t('What you need to do (optional)')}</span>
            <input
              className={`${fieldClass} h-9 w-full px-3`}
              maxLength={CONFIRMATION_INSTRUCTION_LIMIT}
              value={value.instruction}
              disabled={disabled}
              aria-describedby={hintId}
              onChange={(event) => onChange({ ...value, instruction: event.target.value })}
            />
          </label>
          <p id={hintId} className="text-[12px] text-tertiary">
            {t('Shown only to you, in the chat of this workflow.')}
          </p>
        </div>
      )}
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
