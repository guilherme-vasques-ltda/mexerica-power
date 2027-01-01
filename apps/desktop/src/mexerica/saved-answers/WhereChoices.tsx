import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import clsx from 'clsx'
import { useId } from 'react'

import { t } from '../../i18n'

export type Choice = {
  value: string
  title: string
  detail?: string
  disabled?: boolean
}

/** One choice out of a few, each with a line that says what it means or why it is off. */
export function Choices({
  legend,
  choices,
  value,
  onChange,
}: {
  legend: string
  choices: Choice[]
  value: string
  onChange: (value: string) => void
}) {
  const id = useId()

  return (
    <div>
      <div id={id} className="mb-1 font-medium">
        {legend}
      </div>
      <RadioGroup
        value={value}
        onValueChange={(next: string) => onChange(next)}
        aria-labelledby={id}
      >
        {choices.map((choice) => (
          <label
            key={choice.value}
            className={clsx(
              'flex items-start gap-2.5 py-1.5',
              choice.disabled ? 'cursor-not-allowed text-tertiary' : 'cursor-pointer',
            )}
          >
            <Radio.Root
              value={choice.value}
              disabled={choice.disabled}
              aria-labelledby={`${id}-${choice.value}`}
              aria-describedby={choice.detail ? `${id}-${choice.value}-detail` : undefined}
              className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border border-line-control bg-surface-sheet outline-none focus-visible:ring-2 focus-visible:ring-line-focus data-[checked]:border-action-primary data-[disabled]:opacity-50"
            >
              <Radio.Indicator className="size-2 rounded-full bg-action-primary" />
            </Radio.Root>
            <span className="min-w-0 break-words">
              <span id={`${id}-${choice.value}`} dir="auto" className="block">
                {choice.title}
              </span>
              {choice.detail && (
                <span
                  id={`${id}-${choice.value}-detail`}
                  className={clsx('block text-[12.5px]', !choice.disabled && 'text-secondary')}
                >
                  {choice.detail}
                </span>
              )}
            </span>
          </label>
        ))}
      </RadioGroup>
    </div>
  )
}

export const WhereChoices = (props: Omit<Parameters<typeof Choices>[0], 'legend'>) => (
  <Choices legend={t('Where it applies')} {...props} />
)
