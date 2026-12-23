import { useId } from 'react'

import { fieldClass } from '../../components/ui/input-group'
import { t } from '../../i18n'
import { MAX_STOP_POINTS, stopPointLines } from './editorState'

/** Where the person asks the Bot to stop and ask first, one per line (MEP-1782). */
export function TriggerStopPointsField({
  value,
  invalid,
  onChange,
}: {
  value: string
  invalid: boolean
  onChange: (value: string) => void
}) {
  const id = useId()

  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-3 text-secondary">
        <label htmlFor={id}>{t('Stop and ask me before…')}</label>
        <span className="shrink-0 text-xs tabular-nums">
          {stopPointLines(value).length}/{MAX_STOP_POINTS}
        </span>
      </div>
      <textarea
        id={id}
        className={`${fieldClass} block min-h-16 resize-y py-2`}
        value={value}
        placeholder={t('Sending the email')}
        aria-invalid={invalid || undefined}
        aria-describedby={`${id}-hint`}
        onChange={(event) => onChange(event.target.value)}
      />
      <p id={`${id}-hint`} className="text-xs leading-5 text-secondary">
        {t(
          'One per line. The Bot is asked to show you what it will do and wait for your answer. It is a request, not a lock: the Bot can miss it.',
        )}
      </p>
    </div>
  )
}
