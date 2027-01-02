/** A count as citrus segments. The words beside it say the same. */
export function Gomos({ done, total }: { done: number; total: number }) {
  return (
    <span className="flex items-center gap-1" aria-hidden="true">
      {Array.from({ length: total }, (_, i) => (
        <svg key={i} viewBox="2 10 28 15" className="h-2.5 w-5 shrink-0">
          <path
            d="M3 11h26a13 13 0 0 1-26 0Z"
            className={i < done ? 'fill-line-brand' : 'fill-current text-tertiary/50'}
          />
          <path
            d="M6 13h8.6v8.2A10 10 0 0 1 6 13Zm11.4 0H26a10 10 0 0 1-8.6 8.2Z"
            className={i < done ? 'fill-avatar-white/60' : 'fill-surface-sheet/70'}
          />
        </svg>
      ))}
    </span>
  )
}
