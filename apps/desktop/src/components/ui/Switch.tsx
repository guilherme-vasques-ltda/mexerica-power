// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'

// Shared toggle switch. Desktop previously hand-rolled this at every call site
// (Sidebar, Table, Triggers, Lark groups, …), which is how the Lark one ended
// up visually broken. One styled control, reused. Kept hand-rolled (not Base UI
// yet) to match the existing call sites; safe to swap for Base UI Switch later.
export function Switch({
  checked,
  onChange,
  disabled,
  saving,
  label,
}: {
  checked: boolean
  onChange: (next: boolean) => void
  disabled?: boolean
  /** Its own change is on the way: it ignores presses and, unlike `disabled`, keeps focus. */
  saving?: boolean
  /** aria-label — required when there's no visible text label next to the switch. */
  label?: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      aria-disabled={saving || undefined}
      onClick={() => {
        if (!saving) onChange(!checked)
      }}
      className={clsx(
        'relative inline-flex h-5 w-9 flex-shrink-0 cursor-pointer items-center rounded-full outline-none transition-colors motion-reduce:transition-none',
        'focus-visible:ring-1 focus-visible:ring-line-focus focus-visible:ring-offset-1 focus-visible:ring-offset-surface-sheet',
        'disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50',
        checked
          ? 'bg-action-primary'
          : 'bg-surface-sunken ring-1 ring-inset ring-[rgb(var(--color-text-tertiary))]',
      )}
    >
      <span
        className={clsx(
          'inline-block h-4 w-4 rounded-full shadow-sm transition-transform motion-reduce:transition-none',
          checked
            ? 'translate-x-[18px] rtl:-translate-x-[18px] bg-[rgb(var(--color-text-inverse))]'
            : 'translate-x-0.5 rtl:-translate-x-0.5 bg-[rgb(var(--color-text-secondary))]',
        )}
      />
    </button>
  )
}
