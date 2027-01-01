import { clsx } from 'clsx'

/** The small segmented switch between a few ways to see the same thing. */
export function RangeSwitch<Value extends string | number>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly { value: Value; label: string }[]
  value: Value
  onChange: (value: Value) => void
  label: string
}) {
  return (
    <div
      className="flex gap-0.5 rounded-md border border-line-control/70 p-0.5"
      role="radiogroup"
      aria-label={label}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          onClick={() => onChange(option.value)}
          className={clsx(
            'rounded px-1.5 py-0.5 text-[11px]',
            value === option.value
              ? 'bg-state-selected text-main'
              : 'text-tertiary hover:bg-state-hover hover:text-main',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
