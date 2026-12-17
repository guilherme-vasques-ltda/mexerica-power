import { CalendarDays } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'

import { locale, t } from '../../i18n'

import { dateText, parseDate, parseTime } from './localDate'

import type { ChangeEvent, KeyboardEvent } from 'react'

/**
 * A typed field whose text stays apart from its value until it reads as one.
 * Typing commits only an unmistakable value; leaving the field or pressing Enter
 * also takes the short forms, and an unreadable text blocks the form.
 */
function useTypedField({
  value,
  change,
  show,
  read,
  message,
}: {
  value: string
  change: (value: string) => void
  show: (value: string) => string
  read: (text: string, typing: boolean) => string | null
  message: string
}) {
  const field = useRef<HTMLInputElement>(null)
  const [text, setText] = useState(() => show(value))
  const [seen, setSeen] = useState(value)
  const [invalid, setInvalid] = useState(false)
  const parse = (typed: string, typing: boolean) => (typed.trim() ? read(typed, typing) : '')

  if (seen !== value) {
    setSeen(value)
    setInvalid(false)
    if (parse(text, false) !== value) setText(show(value))
  }
  useEffect(() => {
    field.current?.setCustomValidity(invalid ? message : '')
  }, [invalid, message])
  const commit = () => {
    const parsed = parse(text, false)

    field.current?.setCustomValidity(parsed === null ? message : '')
    flushSync(() => {
      setInvalid(parsed === null)
      if (parsed === null) return
      setText(show(parsed))
      if (parsed !== value) change(parsed)
    })
  }

  return {
    ref: field,
    type: 'text',
    inputMode: 'numeric',
    autoComplete: 'off',
    value: text,
    'aria-invalid': invalid || undefined,
    onChange: (event: ChangeEvent<HTMLInputElement>) => {
      const parsed = parse(event.target.value, true)

      setText(event.target.value)
      setInvalid(false)
      if (parsed !== null && parsed !== value) change(parsed)
    },
    onBlur: commit,
    onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === 'Enter') commit()
    },
  } as const
}

/**
 * A date typed and shown in the app's language. The calendar button, or Alt+Down in
 * the field, opens the system's own picker; the value is always the civil `yyyy-mm-dd`.
 */
export function DateInput({
  value,
  change,
  label,
  min,
  disabled,
}: {
  value: string
  change: (value: string) => void
  label: string
  min?: string
  disabled?: boolean
}) {
  const year = new Date().getFullYear()
  const picker = useRef<HTMLInputElement>(null)
  const field = useTypedField({
    value,
    change,
    show: (next) => dateText(next, locale),
    read: (typed, typing) => parseDate(typed, locale, year, typing),
    message: t('Enter a valid date.'),
  })

  return (
    <span className="personal-task-date">
      <input
        {...field}
        aria-label={label}
        placeholder={t('No date')}
        title={dateText(`${String(year)}-12-31`, locale)}
        disabled={disabled}
        onKeyDown={(event) => {
          field.onKeyDown(event)
          if (event.altKey && event.key === 'ArrowDown') picker.current?.showPicker()
        }}
      />
      <button
        type="button"
        tabIndex={-1}
        disabled={disabled}
        aria-label={t('Open calendar')}
        onClick={() => picker.current?.showPicker()}
      >
        <CalendarDays size={15} aria-hidden />
      </button>
      <input
        ref={picker}
        type="date"
        tabIndex={-1}
        aria-hidden
        value={value}
        min={min ?? '1000-01-01'}
        max="9999-12-31"
        disabled={disabled}
        onChange={(event) => change(event.target.value)}
      />
    </span>
  )
}

/** A time typed in 24 hours (`16:30`, `16h30`, `1630`); the value is `HH:mm`. */
export function TimeInput({
  value,
  change,
  label,
  disabled,
}: {
  value: string
  change: (value: string) => void
  label: string
  disabled?: boolean
}) {
  const field = useTypedField({
    value,
    change,
    show: (next) => next,
    read: (typed, typing) =>
      typing && !/^\d{2}:\d{2}$/u.test(typed.trim()) ? null : parseTime(typed),
    message: t('Enter a valid time.'),
  })

  return <input {...field} aria-label={label} placeholder="--:--" disabled={disabled} />
}
