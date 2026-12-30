import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import type { QuestionField } from './contract'

export function QuestionAnswer({
  field,
  disabled,
  send,
}: {
  field: QuestionField
  disabled: boolean
  send: (value: number) => void
}) {
  const [value, setValue] = useState('')
  const number = Number(value)
  const valid =
    value !== '' && Number.isFinite(number) && number >= 0 && number <= 1_000_000_000_000

  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (valid && !disabled) send(number)
      }}
    >
      {field.kind === 'number' ? (
        <label className="block max-w-xs space-y-1">
          <span className="block">
            {t('Your answer')} · <bdi>{field.unit}</bdi>
          </span>
          <input
            className={`${fieldClass} h-9 w-full px-3`}
            type="number"
            inputMode="decimal"
            min={0}
            max={1_000_000_000_000}
            step="any"
            required
            value={value}
            disabled={disabled}
            onChange={(event) => setValue(event.target.value)}
          />
        </label>
      ) : (
        <AppSelect
          className="max-w-xs"
          ariaLabel={t('Your answer')}
          options={field.options.map((option, index) => ({ label: option, value: String(index) }))}
          value={value}
          onValueChange={setValue}
          disabled={disabled}
        />
      )}
      <Button type="submit" disabled={!valid || disabled}>
        {t('Send answer')}
      </Button>
    </form>
  )
}
