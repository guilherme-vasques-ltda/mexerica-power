import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import clsx from 'clsx'
import { Check } from 'lucide-react'
import { useId } from 'react'

import { sky } from './copy.ts'

import type { SkyKey } from './copy.ts'

const OPTION =
  'flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 outline-none transition-colors ' +
  'focus-visible:ring-2 focus-visible:ring-line-focus data-[disabled]:cursor-not-allowed data-[disabled]:opacity-60'

/** One explicit choice among a closed list. Nothing is chosen until the person chooses. */
export function Choice<T extends string>({
  label,
  name,
  options,
  value,
  disabled,
  onChoose,
}: {
  label: string
  name: string
  options: readonly { value: T; title: SkyKey; text: SkyKey; disabled?: boolean }[]
  value: T | null
  disabled: boolean
  onChoose: (value: string) => void
}) {
  const id = useId()

  return (
    <div className="space-y-1.5">
      <p className="text-[12px] font-semibold text-secondary">{label}</p>
      <RadioGroup
        // Base UI wants a string: the empty one is "nothing chosen", and matches no option.
        value={value ?? ''}
        disabled={disabled}
        aria-label={label}
        onValueChange={(next: string) => onChoose(next)}
        className="grid gap-2 sm:grid-cols-2"
      >
        {options.map((option) => (
          <Radio.Root
            key={option.value}
            value={option.value}
            disabled={option.disabled}
            aria-labelledby={`${id}-${option.value}-title`}
            aria-describedby={`${id}-${option.value}-text`}
            {...{ [`data-live-${name}`]: option.value }}
            className={clsx(
              OPTION,
              option.value === value
                ? 'border-action-primary bg-state-selected'
                : 'border-line-control',
            )}
          >
            <span className="min-w-0 flex-1">
              <span
                id={`${id}-${option.value}-title`}
                className="block text-[13px] font-semibold text-main"
              >
                {sky(option.title)}
              </span>
              <span
                id={`${id}-${option.value}-text`}
                className="mt-0.5 block text-[12px] text-tertiary"
              >
                {sky(option.text)}
              </span>
            </span>
            <Radio.Indicator aria-hidden className="mt-0.5 shrink-0 text-main">
              <Check size={14} />
            </Radio.Indicator>
          </Radio.Root>
        ))}
      </RadioGroup>
    </div>
  )
}
