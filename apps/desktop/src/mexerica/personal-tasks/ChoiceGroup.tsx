import { useEffect, useId, useRef } from 'react'

import { t } from '../../i18n'

export function ChoiceGroup({
  name,
  label,
  value,
  options,
}: {
  name: string
  label: string
  value: string
  options: (readonly [string, string])[]
}) {
  return (
    <div className="personal-task-choice" role="radiogroup" aria-label={label}>
      {options.map(([option, text]) => (
        <label key={option}>
          <input type="radio" name={name} value={option} defaultChecked={value === option} />
          {text}
        </label>
      ))}
    </div>
  )
}

export type Leaving = {
  /** A new one each time the person tries to leave. */
  asked: object
  blocked: boolean
  discard: () => void
  keep: () => void
}

export function DiscardNotice({ asked, blocked, discard, keep }: Leaving) {
  const question = useId()
  const stay = useRef<HTMLButtonElement>(null)

  // The click that asked may be outside the panel, or below a long note: this shows the question.
  // After the render, because a date field reads its text when it loses the focus.
  useEffect(() => queueMicrotask(() => stay.current?.focus()), [asked])

  return (
    <div className="personal-task-notice" role="alert">
      <p id={question}>{t('Discard the unsaved changes to this task?')}</p>
      <button type="button" disabled={blocked} onClick={discard}>
        {t('Discard changes')}
      </button>
      <button ref={stay} type="button" aria-describedby={question} onClick={keep}>
        {t('Keep editing')}
      </button>
    </div>
  )
}
