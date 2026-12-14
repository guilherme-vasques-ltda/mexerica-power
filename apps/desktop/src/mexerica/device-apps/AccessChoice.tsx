import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import clsx from 'clsx'

import type { DeviceAppAccess } from './contract'

/** What the Bot may do in one app, as buttons side by side: the choice made is the one lit. */
export function AccessChoice({
  value,
  choices,
  disabled,
  ariaLabel,
  onChange,
}: {
  value: DeviceAppAccess
  choices: { value: DeviceAppAccess; label: string }[]
  disabled: boolean
  ariaLabel: string
  onChange: (access: DeviceAppAccess) => void
}) {
  return (
    <RadioGroup
      value={value}
      onValueChange={(next: string) => onChange(next as DeviceAppAccess)}
      disabled={disabled}
      aria-label={ariaLabel}
      className="inline-flex shrink-0 rounded-lg border border-line-control bg-surface-sheet p-0.5"
    >
      {choices.map((choice) => (
        <Radio.Root
          key={choice.value}
          value={choice.value}
          className={clsx(
            'cursor-pointer rounded-md px-2.5 py-1 text-[12px] font-medium outline-none transition-colors',
            'focus-visible:ring-2 focus-visible:ring-line-focus data-[disabled]:cursor-not-allowed data-[disabled]:opacity-60',
            choice.value === value
              ? choice.value === 'none'
                ? 'bg-state-selected text-main'
                : 'bg-action-primary text-inverse'
              : 'text-secondary hover:text-main',
          )}
        >
          {choice.label}
        </Radio.Root>
      ))}
    </RadioGroup>
  )
}
