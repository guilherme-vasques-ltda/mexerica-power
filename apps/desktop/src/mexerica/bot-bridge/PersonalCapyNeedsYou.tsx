import { clsx } from 'clsx'
import { CloudOff, Hand } from 'lucide-react'

/** A shape of its own, so color is never the only sign. */
export function NeedsYouMark({
  label,
  stale,
  hint,
  className,
}: {
  label: string
  stale?: boolean
  hint?: string
  className?: string
}) {
  const Icon = stale ? CloudOff : Hand

  return (
    <span
      role="img"
      aria-label={label}
      title={hint}
      className={clsx(
        'flex size-4 shrink-0 items-center justify-center',
        stale ? 'text-tertiary' : 'text-action-primary',
        className,
      )}
    >
      <Icon className="size-3.5" aria-hidden />
    </span>
  )
}
