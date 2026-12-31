import { clsx } from 'clsx'
import { Hand } from 'lucide-react'

/** A shape of its own, so color is never the only sign. */
export function NeedsYouMark({ label, className }: { label: string; className?: string }) {
  return (
    <span
      role="img"
      aria-label={label}
      className={clsx(
        'flex size-4 shrink-0 items-center justify-center text-action-primary',
        className,
      )}
    >
      <Hand className="size-3.5" aria-hidden />
    </span>
  )
}
