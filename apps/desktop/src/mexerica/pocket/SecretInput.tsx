import { Eye, EyeOff } from 'lucide-react'
import { useState } from 'react'

import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { t } from '../../i18n'

/** The field of a key or password: hidden as it is typed, shown only when asked. */
export function SecretInput({
  label,
  value,
  disabled,
  onValue,
}: {
  label: string
  value: string
  disabled: boolean
  onValue: (value: string) => void
}) {
  const [revealed, setRevealed] = useState(false)

  return (
    <InputGroup className="flex min-w-0 items-center rounded-lg border border-line-control bg-surface focus-within:border-line-focus">
      <InputGroupInput
        type={revealed ? 'text' : 'password'}
        autoComplete="off"
        spellCheck={false}
        aria-label={label}
        placeholder={t('Paste the value')}
        value={value}
        disabled={disabled}
        onChange={(event) => onValue(event.target.value)}
        className="px-3 py-2 font-mono text-[13px] text-main"
      />
      <button
        type="button"
        aria-pressed={revealed}
        aria-label={revealed ? t('Hide values') : t('Reveal values')}
        onClick={() => setRevealed((shown) => !shown)}
        className="flex size-8 shrink-0 items-center justify-center rounded text-tertiary outline-none hover:text-secondary focus-visible:ring-1 focus-visible:ring-line-focus"
      >
        {revealed ? (
          <EyeOff aria-hidden className="size-4" />
        ) : (
          <Eye aria-hidden className="size-4" />
        )}
      </button>
    </InputGroup>
  )
}
