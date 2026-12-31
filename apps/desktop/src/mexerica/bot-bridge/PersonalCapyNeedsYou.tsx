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

/** Words an agent wrote: always a quote with its author, so they never pass for the app's. */
export function CapyQuote({
  text,
  author,
  clip,
}: {
  text: string
  author: string
  clip?: boolean
}) {
  return (
    <span className="block border-s-2 border-line-control ps-2 text-secondary">
      {/* The <bdi> does the cutting: it knows its own direction, so the start is never lost. */}
      <q className={clip ? 'flex' : 'block break-words'}>
        <bdi className={clip ? 'min-w-0 truncate' : undefined}>{text}</bdi>
      </q>
      <cite className="flex gap-1 text-[12px] not-italic">
        — <bdi className="min-w-0 truncate">{author}</bdi>
      </cite>
    </span>
  )
}
