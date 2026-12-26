import { useState } from 'react'

import { fieldClass } from '../../../components/ui/input-group'
import { AppSelect } from '../../../components/ui/select'
import { t } from '../../../i18n'

const CUSTOM = 'custom'

/** A few common values, or any whole number in range typed in. */
export function NumberChoice({
  label,
  inputLabel,
  value,
  steps,
  min,
  max,
  format,
  busy,
  onSave,
}: {
  label: string
  inputLabel: string
  value: number
  steps: readonly number[]
  min: number
  max: number
  format: (value: number) => string
  busy: boolean
  onSave: (value: number) => void
}) {
  const [custom, setCustom] = useState(!steps.includes(value))
  const [draft, setDraft] = useState(String(value))
  const commit = () => {
    const next = Number(draft)

    if (Number.isInteger(next) && next >= min && next <= max && next !== value) onSave(next)
  }

  return (
    <span className="inline-flex items-center gap-1.5">
      <AppSelect
        size="sm"
        ariaLabel={label}
        value={custom ? CUSTOM : String(value)}
        disabled={busy}
        options={[
          ...steps.map((step) => ({ value: String(step), label: format(step) })),
          { value: CUSTOM, label: t('Custom') },
        ]}
        onValueChange={(next) => {
          setCustom(next === CUSTOM)
          if (next !== CUSTOM) onSave(Number(next))
        }}
      />
      {custom && (
        <input
          type="number"
          aria-label={inputLabel}
          min={min}
          max={max}
          step={1}
          className={`${fieldClass} h-8 w-20`}
          value={draft}
          disabled={busy}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
              event.preventDefault()
              event.currentTarget.blur()
            }
          }}
        />
      )}
    </span>
  )
}
